import { I } from '../../components/icons'

/** The stop button every moving scene carries. Hidden with reduced motion, where nothing moves. */
export function ScenePause({ ctl }: { ctl: { paused: boolean; still: boolean; toggle: () => void } }) {
  if (ctl.still) return null
  return (
    <button type="button" className="scene-pause" onClick={ctl.toggle} aria-label={ctl.paused ? 'Continuar animação' : 'Pausar animação'} title={ctl.paused ? 'Continuar' : 'Pausar'}>
      {ctl.paused ? <I.play width={12} /> : <I.pause width={12} />}
    </button>
  )
}
