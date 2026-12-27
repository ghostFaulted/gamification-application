import './BackgroundDecor.css';

/**
 * Decorative page background (Redesign v3, light): blurred gradients, dot grid, halftone,
 * dotted circles, hatched square and grain. Purely visual: it sits behind the content,
 * ignores the pointer and is hidden from assistive technology.
 */
export function BackgroundDecor({ variant = 'page' }: { variant?: 'page' | 'login' }) {
  return (
    <div
      className={variant === 'login' ? 'bg-decor bg-decor--login' : 'bg-decor'}
      aria-hidden="true"
      data-testid="background-decor"
    >
      <div className="bg-decor__glow bg-decor__glow--a" />
      <div className="bg-decor__glow bg-decor__glow--b" />
      <div className="bg-decor__glow bg-decor__glow--c" />
      <div className="bg-decor__grid" />
      <div className="bg-decor__halftone" />
      <div className="bg-decor__rings" />
      <div className="bg-decor__wave" />
      <div className="bg-decor__hatch" />
      <div className="bg-decor__grain" />
    </div>
  );
}
