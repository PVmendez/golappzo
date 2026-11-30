/** Pelotita de fútbol (decorativa): un ícono por gol en los botones de jugador. */
export function Pelota({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <circle cx="12" cy="12" r="10.5" fill="#fff" stroke="#05070d" strokeWidth="1.5" />
      <path d="M12 7.2l3.6 2.6-1.4 4.2H9.8L8.4 9.8z" fill="#05070d" />
      <path
        d="M12 7.2V2M15.6 9.8l4.9-1.6M14.2 14l3 4.2M9.8 14l-3 4.2M8.4 9.8L3.5 8.2"
        stroke="#05070d"
        strokeWidth="1.3"
        fill="none"
      />
    </svg>
  )
}
