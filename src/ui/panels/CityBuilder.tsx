import { createPortal } from "react-dom";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { Side, TileCard } from "../../engine";
import { RESOURCES, SIDES, WONDERS, ctxOf, tileYield } from "../../engine";
import type { Player } from "../../engine";
import { ConfirmButton } from "../ConfirmButton";
import { Res } from "../icons";
import { usePrefs } from "../prefsStore";
import { useRightUndo } from "../rightUndo";
import type { ResName } from "../resUrls";
import cityIcon from "../../assets/icons/city.png";
import type { BuildSlot } from "../world3d/BuildScene";

// 3D 무대는 three.js가 커서 필요할 때 불러온다
const CityStage = lazy(() =>
  import("../world3d/CityStage").then((m) => ({ default: m.CityStage })),
);

/** 문명 색 (자리 순서, 3D 지도와 같은 색) */
const PLAYER_COLORS = ["#d23b3b", "#2f6fd6", "#e0a526", "#2fa05a", "#8b4fc9"];

interface Props {
  hand: TileCard[];
  player: Player;
  label: string;
  onBuild: (
    cityTileId: number,
    sideTiles: Partial<Record<Side, number>>,
  ) => void;
  extra?: React.ReactNode;
  /** 불모지 탈출: 타일을 "불모지" 칸에 끌어다 놓고(원하는 만큼) 버튼을 누르면 그 타일을 버리고 같은 수만큼 새로 뽑는다 */
  wasteland?: { onDiscard: (tileIds: number[]) => void; warn: string };
}

/** 칸 이름: `city`, 사방(`N`…), `x0`… = 추가 타일, `d0`… = 불모지 탈출 */
type Cell = "city" | Side | `x${number}` | `d${number}`;
const isWaste = (k: string): boolean => k.startsWith("d");
/** 십자 5칸 + 손이 5장을 넘으면 넘는 만큼의 추가 타일 칸 */
const cellsFor = (n: number): Cell[] => [
  "city",
  ...SIDES,
  ...Array.from({ length: Math.max(0, n - 5) }, (_, i) => `x${i}` as const),
];

/** 칸 사이 간격 (타일 한 변 = 1) */
const GAP = 1.12;
const SIDE_POS: Record<Side, [number, number]> = {
  N: [0, -GAP],
  E: [GAP, 0],
  S: [0, GAP],
  W: [-GAP, 0],
};

/**
 * 손에 든 타일로 도시를 세운다 (3D): 받은 타일이 탁자 위 십자 칸에 떨어지고, 끌어서(마우스·손가락) 자리를 바꾼다.
 * 가운데 칸 타일이 도시가 된다. "도시 건설"을 누르면 그 타일에서 성이 솟아오른 뒤 도시가 세워진다.
 * 타일을 눌러 집고 다른 타일을 누르면 둘의 자리가 바뀐다 (끌기 어려울 때).
 * 손이 5장을 넘으면(엘도라도 발견 등) 넘는 타일은 "추가" 칸에 둔다: 영토로 붙는다.
 * 불모지 탈출을 할 수 있으면 오른쪽에 불모지 칸이 있다: 바꿀 타일을 거기에 넣고 버튼을 누른다.
 */
export function CityBuilder({
  hand,
  player,
  label,
  onBuild,
  extra,
  wasteland,
}: Props) {
  const { prefs } = usePrefs();
  const CELLS = cellsFor(hand.length);
  const WASTE_CELLS: Cell[] = hand.map((_, i) => `d${i}` as const);
  // 처음 배치: 1장째가 도시, 나머지는 위·오른쪽·아래·왼쪽, 그다음 추가 타일 순서
  const [at, setAt] = useState<Partial<Record<Cell, number>>>(() => {
    const init: Partial<Record<Cell, number>> = {};
    hand.forEach((c, i) => (init[CELLS[i]] = c.id));
    return init;
  });
  const [held, setHeld] = useState<number | null>(null);
  // 우클릭으로 직전 자리 바꾸기를 취소한다
  const [past, setPast] = useState<Partial<Record<Cell, number>>[]>([]);
  const [hover, setHover] = useState<TileCard | null>(null);
  const [building, setBuilding] = useState(false);
  const build = useRef<((id: number) => Promise<void>) | null>(null);

  const cellOf = (id: number) =>
    [...CELLS, ...WASTE_CELLS].find((k) => at[k] === id);
  const wasteIds = WASTE_CELLS.flatMap((k) =>
    at[k] !== undefined ? [at[k]!] : [],
  );
  const placedCount = CELLS.filter((k) => at[k] !== undefined).length;
  // 사방(최대 4칸)을 먼저 채워야 한다: 추가 칸은 십자가 다 찬 뒤에만 쓴다
  const sidesFilled = SIDES.filter((k) => at[k] !== undefined).length;
  const valid =
    at.city !== undefined &&
    placedCount === hand.length &&
    sidesFilled === Math.min(SIDES.length, hand.length - 1);

  const put = (id: number, cell: Cell) => {
    const next = { ...at };
    const from = cellOf(id);
    const there = next[cell];
    next[cell] = id;
    if (from && from !== cell) {
      if (there !== undefined) next[from] = there;
      else delete next[from];
    }
    setPast([...past, at]);
    setAt(next);
    setHeld(null);
  };
  useRightUndo(() => {
    if (building) return false;
    if (held !== null) {
      setHeld(null);
      return true;
    }
    if (!past.length) return false;
    setAt(past[past.length - 1]);
    setPast(past.slice(0, -1));
    return true;
  });
  const tap = (id: number) => {
    if (held === null) setHeld(id);
    else if (held === id) setHeld(null);
    else put(held, cellOf(id)!);
  };

  // 불모지 칸은 채운 칸 + 빈 칸 하나만 보인다 (하나 넣으면 다음 칸이 열린다)
  const wasteShown = wasteland
    ? WASTE_CELLS.filter(
        (k) =>
          at[k] !== undefined ||
          k === WASTE_CELLS.find((x) => at[x] === undefined),
      )
    : [];
  const slotKey = [...CELLS, ...wasteShown].join(",");
  const slots = useMemo<BuildSlot[]>(() => {
    const keys = slotKey.split(",") as Cell[];
    const extras = keys.filter((k) => k.startsWith("x"));
    const wastes = keys.filter(isWaste);
    return keys.map((k): BuildSlot => {
      // 이름표: 도시는 가운데 타일 위에 떠 있고, 추가·불모지는 줄마다 하나씩 (사방 칸은 이름표 없이)
      if (k === "city")
        return {
          key: k,
          x: 0,
          z: 0,
          kind: "city",
          label: "도시",
          icon: cityIcon,
          labelAt: [0, 0.62, 0.12],
        };
      if (k.startsWith("x")) {
        const i = extras.indexOf(k);
        return {
          key: k,
          x: (i - (extras.length - 1) / 2) * GAP,
          z: GAP * 2.25,
          kind: "extra",
          label: i === 0 ? "＋ 추가 (영토로 붙음)" : undefined,
          labelAt: [((extras.length - 1) / 2) * GAP, 0, 0.62],
        };
      }
      const wi = wastes.indexOf(k);
      if (isWaste(k))
        return {
          key: k,
          x: GAP * 2.55,
          z: -GAP + wi * GAP,
          kind: "waste",
          label: wi === 0 ? "♻ 불모지" : undefined,
          labelAt: [0, 0, -0.62],
        };
      const [x, z] = SIDE_POS[k as Side];
      return { key: k, x, z, kind: "side" };
    });
  }, [slotKey]);

  const doBuild = async () => {
    if (!valid || building) return;
    const sideTiles: Partial<Record<Side, number>> = {};
    for (const s of SIDES) if (at[s] !== undefined) sideTiles[s] = at[s];
    setBuilding(true);
    setHeld(null);
    await build.current?.(at.city!);
    onBuild(at.city!, sideTiles);
  };

  const heldCard = hand.find((c) => c.id === held);
  const info = hover ?? heldCard ?? null;

  // 3D 화면에서는 무대가 화면 전체를 쓴다 (작은 창 안에서 끌지 않게). 버튼은 아래에 띄운다
  const full = prefs.view3d;
  useEffect(() => {
    if (!full) return;
    document.body.classList.add("build-full");
    return () => document.body.classList.remove("build-full");
  }, [full]);
  const ui = (
    <div className={`panel city-builder${full ? " full" : ""}`}>
      <h3>{label}</h3>
      <div className="build3d-wrap">
        <Suspense
          fallback={
            <div className="build3d build3d-loading">3D 불러오는 중…</div>
          }
        >
          <CityStage
            hand={hand}
            slots={slots}
            at={at}
            held={held}
            color={PLAYER_COLORS[player.id % PLAYER_COLORS.length]}
            sound={prefs.sound}
            onMove={(id, key) => put(id, key as Cell)}
            onTap={tap}
            onHover={setHover}
            yieldOf={(c) => tileYield(c, ctxOf(player))}
            techs={player.techs}
            bindBuild={(f) => (build.current = f)}
          />
        </Suspense>
        <div className="build3d-tip">
          {info ? (
            <TileInfo
              card={info}
              player={player}
              city={cellOf(info.id) === "city"}
            />
          ) : (
            <span className="muted">
              ✋ 끌어서 자리 바꾸기 · 🏰 가운데 = 도시
            </span>
          )}
        </div>
      </div>
      <div className="cb-controls">
        {wasteland && (
          <div className="row build3d-waste">
            <ConfirmButton
              className=""
              disabled={!wasteIds.length || building}
              warn={wasteland.warn}
              onClick={() => wasteIds.length && wasteland.onDiscard(wasteIds)}
            >
              ♻ 불모지 탈출{wasteIds.length ? ` (${wasteIds.length}장)` : ""}
            </ConfirmButton>
            <small className="muted">
              불모지 칸에 넣은 타일을 버리고 같은 수만큼 새로 뽑습니다. 이번
              차례는 끝납니다.
            </small>
          </div>
        )}
        {!valid &&
          (wasteIds.length ? (
            <p className="muted">
              ♻ 불모지 칸에 타일이 있습니다. 불모지 탈출을 누르거나, 도시를
              세우려면 타일을 십자 칸으로 옮기세요.
            </p>
          ) : (
            <p className="error">
              모든 타일을 칸에 놓아야 합니다
              {hand.length > 5 ? " (십자 5칸을 먼저 채우세요)" : ""}.
            </p>
          ))}
        <div className="row">
          <button
            className="primary build3d-go"
            data-hotkey=""
            disabled={!valid || building}
            onClick={doBuild}
          >
            🏰 도시 건설
          </button>
          {extra}
        </div>
      </div>
    </div>
  );
  return full ? createPortal(ui, document.body) : ui;
}

const YIELD_KEYS: ResName[] = ["food", "hammer", "science", "gold"];

/** 타일 한 장 요약: 지형·자원 이름과 산출 아이콘 */
function TileInfo({
  card,
  player,
  city,
}: {
  card: TileCard;
  player: Player;
  city: boolean;
}) {
  const y = tileYield(card, ctxOf(player)) as Partial<Record<ResName, number>>;
  const name = [
    card.terrains.join("·") || "자연경관",
    card.resource ? RESOURCES[card.resource]?.name : null,
    card.wonder ? WONDERS[card.wonder]?.name : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className="tile-info">
      {city && <img className="res-icon" src={cityIcon} alt="도시" />}
      <b>{name}</b>
      {YIELD_KEYS.filter((k) => (y[k] ?? 0) > 0).map((k) => (
        <span key={k} className="tile-info-y">
          <Res name={k} />
          {y[k]}
        </span>
      ))}
    </span>
  );
}
