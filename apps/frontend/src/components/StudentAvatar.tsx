import type { AvatarId } from '@gamification/shared';

const avatars = {
  fox: (
    <>
      <path fill="#ef7839" d="M5 5 17 11H31L43 5 40 23 44 29 24 44 4 29 8 23Z" />
      <path fill="white" d="M4 29Q15 25 24 35Q33 25 44 29L24 44Z" />
      <path d="M19 34H29L24 39Z" />
    </>
  ),
  owl: (
    <>
      <path fill="#936248" d="M5 6 24 13 43 6V28A19 16 0 0 1 5 28Z" />
      <circle fill="#ffe4ab" cx="15" cy="25" r="10" />
      <circle fill="#ffe4ab" cx="33" cy="25" r="10" />
      <path fill="orange" d="M20 31H28L24 37Z" />
    </>
  ),
  cat: (
    <>
      <path fill="#ffb751" d="M5 5 17 13H31L43 5V29Q43 43 24 43T5 29Z" />
      <path d="M21 13H27L24 22ZM20 32H28L24 36Z" />
      <path
        stroke="currentColor"
        strokeWidth="2"
        d="M2 30 12 32M46 30 36 32M3 37 12 35M45 37 36 35"
      />
    </>
  ),
  panda: (
    <>
      <circle cx="10" cy="12" r="8" />
      <circle cx="38" cy="12" r="8" />
      <ellipse fill="white" stroke="currentColor" cx="24" cy="26" rx="20" ry="17" />
      <circle cx="15" cy="26" r="7" />
      <circle cx="33" cy="26" r="7" />
      <path d="M20 34H28L24 38Z" />
    </>
  ),
  penguin: (
    <>
      <rect x="7" y="4" width="34" height="41" rx="17" />
      <path fill="white" d="M24 19Q11 9 10 29C10 47 38 47 38 29Q37 9 24 19" />
      <path fill="#ffa527" d="M17 31 24 28 31 31 24 36Z" />
    </>
  ),
  koala: (
    <>
      <circle fill="#8898b2" cx="10" cy="17" r="10" />
      <circle fill="#8898b2" cx="38" cy="17" r="10" />
      <circle fill="pink" cx="10" cy="17" r="6" />
      <circle fill="pink" cx="38" cy="17" r="6" />
      <rect fill="#b9c9da" x="7" y="9" width="34" height="34" rx="16" />
      <ellipse cx="24" cy="31" rx="5" ry="7" />
    </>
  ),
  robot: (
    <>
      <path stroke="currentColor" strokeWidth="3" d="M24 6V16" />
      <circle fill="#ed5346" cx="24" cy="6" r="4" />
      <rect x="3" y="13" width="42" height="29" rx="9" fill="#5499bc" />
      <rect x="7" y="18" width="34" height="14" rx="6" />
      <path stroke="white" strokeWidth="2" d="M18 37H30" />
    </>
  ),
  rocket: (
    <>
      <path fill="#f25740" d="M15 20 5 31V41L24 33 43 41V31L33 20Z" />
      <path fill="#ffac23" d="M17 33 24 47 31 33Z" />
      <path
        fill="#c0deff"
        stroke="currentColor"
        strokeWidth="2"
        d="M24 2Q10 13 15 35H33Q38 13 24 2Z"
      />
      <circle cx="24" cy="20" r="6" />
      <circle fill="#56d8ef" cx="24" cy="20" r="4" />
    </>
  ),
  wizard: (
    <>
      <circle fill="#f6bb88" cx="24" cy="28" r="16" />
      <path fill="white" d="M8 28 24 35 40 28 34 41 24 46 14 41Z" />
      <path fill="#6444ac" d="M2 21 10 15 19 2 36 5 27 8 38 15 46 21Z" />
      <path fill="#ffd663" d="M21 8 24 13 29 14 24 16 21 20 19 16 14 14 19 13Z" />
    </>
  ),
  knight: (
    <>
      <path fill="#df3c4c" d="M21 15Q20 -5 43 6L46 15Q31 6 28 15Z" />
      <path fill="#90aabe" d="M6 17Q24 1 42 17V36L24 45 6 36Z" />
      <path d="M7 19 24 22 41 19V28L24 31 7 28Z" />
      <path stroke="currentColor" strokeWidth="2" d="M19 33V38M24 34V41M29 33V38" />
    </>
  ),
  dragon: (
    <>
      <path fill="#ffbb43" d="M6 22 3 3 19 15 24 4 29 15 45 3 42 22Z" />
      <path fill="#34ad79" d="M9 19 1 15 5 32 14 41H34L43 32 47 15 39 19Q24 2 9 19" />
      <rect fill="#9be5ad" x="10" y="30" width="28" height="14" rx="7" />
      <circle cx="18" cy="35" r="2" />
      <circle cx="30" cy="35" r="2" />
    </>
  ),
  unicorn: (
    <>
      <path fill="#d269ab" d="M6 23 4 5 17 14H31L44 5 42 26Z" />
      <rect x="8" y="11" width="32" height="33" rx="15" fill="#f3dcfc" />
      <path fill="#f19fc8" d="M10 19Q21 0 38 16L26 15 19 21 20 16Z" />
      <path fill="#ffc033" d="M19 17 24 1 29 17Z" />
      <ellipse cx="24" cy="36" rx="10" ry="6" fill="#f19fc8" />
    </>
  ),
} satisfies Record<AvatarId, React.ReactNode>;

export function StudentAvatar({ id }: { id: AvatarId }) {
  const lightEyes = ['robot', 'panda', 'knight'].includes(id);
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" color="#202c42" fill="currentColor">
      {avatars[id]}
      {id !== 'rocket' && (
        <g fill={lightEyes ? 'white' : 'currentColor'}>
          <circle cx="15" cy="25" r="2.5" />
          <circle cx="33" cy="25" r="2.5" />
        </g>
      )}
    </svg>
  );
}
