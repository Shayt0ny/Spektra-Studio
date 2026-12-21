import mark from '../assets/spektra-mark.svg';

/** Decorative brand mark; the adjacent application name supplies its label. */
export function BrandMark({ className = '' }: { className?: string }) {
  return <img className={`brand-mark ${className}`} src={mark} alt="" aria-hidden="true" draggable={false} />;
}
