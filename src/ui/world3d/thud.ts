/** 지형이 떨어져 붙을 때 "쿵" 소리. 소리 파일 없이 Web Audio로 만든다 (낮은 울림 + 짧은 흙 소리). */
let ctx: AudioContext | null = null

export function thud(volume = 0.6): void {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime
    // 낮은 울림: 주파수가 빠르게 떨어지는 사인파
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(120, t)
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.25)
    gain.gain.setValueAtTime(volume, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.4)
    // 흙 소리: 걸러 낸 잡음
    const len = Math.floor(ctx.sampleRate * 0.18)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 700
    const ng = ctx.createGain()
    ng.gain.value = volume * 0.5
    noise.connect(lp).connect(ng).connect(ctx.destination)
    noise.start(t)
  } catch {
    // 소리를 낼 수 없는 환경 (자동 재생 막힘 등)
  }
}
