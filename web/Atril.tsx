// The lectern of the modo defensa; it also marks what is in the guion.
export function Atril({ tamano = 18 }: { tamano?: number }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M3 4.5h12l-1.5 3h-9zM9 7.5V15M6 15h6" />
    </svg>
  );
}
