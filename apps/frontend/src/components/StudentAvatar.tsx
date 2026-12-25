import type { AvatarId } from '@gamification/shared';

// Faceted paper figures: a shared visual language of crisp folds, not outlines.
const avatars = {
  fox: (
    <>
      <path fill="#CB6536" d="M4 4 18 12H30L44 4 41 22 45 27 24 44 3 27 7 22Z" />
      <path fill="#783B31" d="M8 10 15 14 9 20ZM40 10 33 14 39 20Z" />
      <path fill="#EEA25F" d="M7 22 18 12H30L24 19 13 23 3 27Z" />
      <path fill="#BB552F" d="M24 19 30 12 41 22 45 27 35 23 24 36Z" />
      <path fill="#FFF0D5" d="M3 27 13 23 24 36 35 23 45 27 24 44Z" />
      <path fill="#E8C9A6" d="M24 36 45 27 24 44Z" />
      <path fill="#E88443" d="M13 23 24 19V36Z" />
      <path
        fill="#23333B"
        d="M11 22 20 24 18 28 14 27ZM37 22 28 24 30 28 34 27ZM19 34H29L27 38 24 40 21 38Z"
      />
    </>
  ),
  owl: (
    <>
      <path fill="#80583F" d="M4 5 24 12 44 5 42 21 44 30 34 40 24 44 14 40 4 30 6 21Z" />
      <path fill="#B68852" d="M4 5 24 17V44L4 30 6 21Z" />
      <path fill="#624536" d="M44 5 24 17V44L44 30 42 21Z" />
      <path fill="#D6AB69" d="M4 5 24 12 44 5 24 19Z" />
      <path
        fill="#F7E5BC"
        d="M6 24 10 15 22 18 24 25 20 32 11 32ZM42 24 38 15 26 18 24 25 28 32 37 32Z"
      />
      <path fill="#DDBB82" d="M6 24 20 32H11ZM42 24 28 32H37Z" />
      <path
        fill="#28363C"
        d="M10 23 14 19 19 20 21 25 17 29 12 28ZM38 23 34 19 29 20 27 25 31 29 36 28Z"
      />
      <path fill="#FFF4D9" d="M13 21H16V24H13ZM30 21H33V24H30Z" />
      <path fill="#E9AB45" d="M19 29 24 26 29 29 24 37Z" />
      <path fill="#C77831" d="M24 26 29 29 24 37Z" />
    </>
  ),
  cat: (
    <>
      <path fill="#DDA550" d="M8 4 19 13H29L40 4 43 29 36 38 24 42 12 38 5 29Z" />
      <path fill="#B97C3E" d="M40 4 43 29 36 38 24 42V23L29 13Z" />
      <path fill="#F1C780" d="M8 4 19 13 24 23 5 29Z" />
      <path
        fill="#945535"
        d="M11 11 18 17 11 20ZM37 11 30 17 37 20ZM20 13H28L24 20ZM5 28 14 30 7 32ZM43 28 34 30 41 32ZM8 33 15 33 10 35ZM40 33 33 33 38 35Z"
      />
      <path fill="#28363C" d="M12 23 16 21 19 23 18 28 14 28ZM36 23 32 21 29 23 30 28 34 28Z" />
      <path fill="#FFF0D5" d="M12 35 19 30H29L36 35 24 42Z" />
      <path fill="#E7C59D" d="M24 35 29 30 36 35 24 42Z" />
      <path fill="#784237" d="M20 30H28L24 35Z" />
    </>
  ),
  panda: (
    <>
      <path
        fill="#344750"
        d="M4 12 8 6 16 5 21 13 12 23 4 19ZM44 12 40 6 32 5 27 13 36 23 44 19Z"
      />
      <path fill="#587179" d="M4 12 8 6 16 5 10 16ZM44 12 40 6 32 5 38 16Z" />
      <path fill="#DEE0D6" d="M12 13 24 9 36 13 44 26 40 36 31 42H17L8 36 4 26Z" />
      <path fill="#BFCBC8" d="M24 9 36 13 44 26 40 36 31 42H24Z" />
      <path fill="#CDD5CD" d="M12 13 24 9 36 13 24 16Z" />
      <path fill="#FFF9EB" d="M12 13 24 16V30L4 26Z" />
      <path
        fill="#41545D"
        d="M8 24 16 17 22 21 20 29 13 33 8 30ZM40 24 32 17 26 21 28 29 35 33 40 30Z"
      />
      <path fill="#23333B" d="M8 30 22 21 20 29 13 33ZM40 30 26 21 28 29 35 33Z" />
      <path
        fill="#FFF9EB"
        d="M14 24 17 22 19 25 16 28 14 27ZM30 24 33 22 35 25 32 28 30 27ZM14 35 24 29 34 35 24 41Z"
      />
      <path fill="#28363C" d="M19 32H29L27 36 24 38 21 36Z" />
    </>
  ),
  penguin: (
    <>
      <path fill="#376173" d="M24 3 35 8 39 21 45 35 36 32 32 42H16L12 32 3 35 9 21 13 8Z" />
      <path fill="#213F52" d="M24 3 35 8 39 21 45 35 36 32 32 42H24ZM3 35 9 21 12 32Z" />
      <path fill="#528396" d="M13 8 24 3V19L9 21Z" />
      <path fill="#F5F1DE" d="M11 21 16 13 24 18 32 13 37 21 34 35 24 42 14 35Z" />
      <path fill="#C7DAD6" d="M24 26 37 21 34 35 24 42Z" />
      <path fill="#253841" d="M14 19 18 17 20 20 18 23 15 22ZM34 19 30 17 28 20 30 23 33 22Z" />
      <path fill="#E6A342" d="M18 24 24 21 30 24 24 30ZM8 45 17 38 23 45ZM40 45 31 38 25 45Z" />
      <path fill="#BF7136" d="M18 24H30L24 30Z" />
    </>
  ),
  koala: (
    <>
      <path
        fill="#7D9298"
        d="M1 14 7 6 17 7 21 20 10 30 2 24ZM47 14 41 6 31 7 27 20 38 30 46 24Z"
      />
      <path fill="#E0BCAA" d="M5 15 9 10 16 13 10 25 5 22ZM43 15 39 10 32 13 38 25 43 22Z" />
      <path fill="#A9BDBD" d="M14 13 24 9 34 13 40 30 35 39 24 43 13 39 8 30Z" />
      <path fill="#81989F" d="M24 9 34 13 40 30 35 39 24 43Z" />
      <path fill="#C6D3CF" d="M14 13 24 9V20L8 30Z" />
      <path fill="#F0E9D7" d="M8 30 24 27 40 30 35 39 24 43 13 39Z" />
      <path fill="#D1D5CA" d="M24 27 40 30 35 39 24 43Z" />
      <path
        fill="#253841"
        d="M11 23 15 21 18 24 16 28 12 27ZM37 23 33 21 30 24 32 28 36 27ZM18 32 20 23 24 20 28 23 30 32 24 37Z"
      />
      <path fill="#475A61" d="M18 32 20 23 24 20V37Z" />
    </>
  ),
  robot: (
    <>
      <path fill="#386466" d="M2 22 10 19V36L2 32ZM46 22 38 19V36L46 32ZM22 6H26V14H22Z" />
      <path fill="#E1AA50" d="M19 5 24 1 29 5 24 9Z" />
      <path fill="#548C88" d="M7 17 14 12 24 10 34 12 41 17V35L34 42H14L7 35Z" />
      <path fill="#8EC1B4" d="M7 17 14 12 24 10 34 12 41 17 24 21Z" />
      <path fill="#35696D" d="M41 17V35L34 42H24V21Z" />
      <path fill="#CEE9D9" d="M10 21 24 18 38 21V31L24 34 10 31Z" />
      <path fill="#A5CFC5" d="M24 18 38 21V31L24 34Z" />
      <path fill="#243F49" d="M14 23H20V29H14ZM28 23H34V29H28ZM17 36H31L29 39H19Z" />
    </>
  ),
  rocket: (
    <>
      <path fill="#BF6841" d="M15 21 4 31V42L18 35ZM33 21 44 31V42L30 35Z" />
      <path fill="#E59B59" d="M15 21 4 31V42ZM33 21 44 31 34 33Z" />
      <path fill="#D8E6DF" d="M24 2 35 15 36 29 30 37H18L12 29 13 15Z" />
      <path fill="#8DAFAB" d="M24 2 35 15 36 29 30 37H24Z" />
      <path fill="#D67C48" d="M24 2 35 15 24 12 13 15Z" />
      <path fill="#A75236" d="M24 2 35 15 24 12Z" />
      <path fill="#345968" d="M16 22 20 15H28L32 22 28 29H20Z" />
      <path fill="#88C5CC" d="M19 22 22 18H26L29 22 26 26H22Z" />
      <path fill="#E4F6EE" d="M19 22 22 18H26L22 26Z" />
      <path fill="#ECA446" d="M16 37H32L24 47Z" />
      <path fill="#FFE09A" d="M20 37H28L24 44Z" />
      <path fill="#345968" d="M16 34H32L30 39H18Z" />
    </>
  ),
  wizard: (
    <>
      <path fill="#59578B" d="M10 22H38L43 40 24 44 5 40Z" />
      <path fill="#ECC89F" d="M10 20H38L36 33 24 41 12 33Z" />
      <path fill="#C7906E" d="M24 20H38L36 33 24 41Z" />
      <path fill="#827AAF" d="M12 16 21 2 38 5 28 9 36 16 24 20Z" />
      <path fill="#4D4C81" d="M21 2 38 5 28 9 36 16 24 20Z" />
      <path fill="#AAA1CB" d="M21 2 24 20 12 16Z" />
      <path fill="#57548A" d="M2 22 12 16 24 18 36 16 46 22 24 24Z" />
      <path fill="#393C69" d="M24 18 36 16 46 22 24 24Z" />
      <path fill="#EDC368" d="M19 17 24 11 29 17 24 21Z" />
      <path fill="#28363C" d="M13 26H19L18 30H14ZM35 26H29L30 30H34Z" />
      <path fill="#F8EFD8" d="M9 31 18 30 24 34 30 30 39 31 33 40 24 46 15 40Z" />
      <path fill="#B1B4BC" d="M24 34 30 30 39 31 33 40 24 46Z" />
      <path fill="#D3CDBF" d="M9 31 24 34 24 46 15 40Z" />
    </>
  ),
  knight: (
    <>
      <path fill="#AD5942" d="M20 12 23 4 34 1 43 5 46 12 36 8 29 15Z" />
      <path fill="#D88955" d="M20 12 23 4 34 1 29 8Z" />
      <path fill="#A1B5BB" d="M9 16 24 8 39 16 42 30 36 39 24 45 12 39 6 30Z" />
      <path fill="#D5E0DC" d="M9 16 24 8V24L6 30Z" />
      <path fill="#69838E" d="M24 8 39 16 42 30 36 39 24 45Z" />
      <path fill="#293F4C" d="M6 22 24 19 42 22 39 30 24 34 9 30Z" />
      <path fill="#B9D2D1" d="M10 24 21 23 20 27 12 27ZM38 24 27 23 28 27 36 27Z" />
      <path fill="#C1D0CD" d="M6 30 24 28 42 30 36 39 24 45 12 39Z" />
      <path fill="#819BA4" d="M24 28 42 30 36 39 24 45Z" />
      <path
        fill="#344F5B"
        d="M15 32 18 33V39L15 37ZM22 32H26V40L24 42 22 40ZM33 32 30 33V39L33 37Z"
      />
    </>
  ),
  dragon: (
    <>
      <path fill="#BC9149" d="M10 20 5 11 5 2 17 14 24 8 31 14 43 2 43 11 38 20Z" />
      <path fill="#E7BF6A" d="M5 2 17 14 12 17ZM43 2 31 14 36 17Z" />
      <path fill="#356550" d="M1 16 16 21 14 37 2 29 8 27ZM47 16 32 21 34 37 46 29 40 27Z" />
      <path fill="#508D70" d="M8 20 18 11H30L40 20 36 36 31 43H17L12 36Z" />
      <path fill="#7FB78C" d="M8 20 18 11 24 23 12 31Z" />
      <path fill="#326A57" d="M30 11 40 20 36 36 24 27 24 23Z" />
      <path fill="#AED097" d="M10 32 24 26 38 32 33 41 24 44 15 41Z" />
      <path fill="#82AB7E" d="M24 26 38 32 33 41 24 44Z" />
      <path
        fill="#F9D683"
        d="M18 11 24 5 30 11 24 19ZM9 19 22 23 19 28 13 27ZM39 19 26 23 29 28 35 27Z"
      />
      <path
        fill="#213F39"
        d="M14 21 18 22 17 28 15 27ZM34 21 30 22 31 28 33 27ZM14 33 21 34 18 38ZM34 33 27 34 30 38Z"
      />
    </>
  ),
  unicorn: (
    <>
      <path fill="#806C9E" d="M4 23 11 12 22 9 29 14 21 44H3L9 31 3 33Z" />
      <path fill="#B09BC6" d="M4 23 11 12 22 9 15 22 3 33ZM9 31 21 44H3Z" />
      <path
        fill="#E3DBD4"
        d="M10 4 23 12 29 13 35 20 36 25 45 32 41 39 32 40 23 33 27 44H11L16 28Z"
      />
      <path fill="#B8B5C0" d="M23 12 29 13 35 20 36 25 45 32 41 39 32 40 23 33Z" />
      <path fill="#C9C1CB" d="M16 28 23 33 27 44H11Z" />
      <path fill="#A48BBC" d="M14 18 23 10 31 13 21 21 13 24ZM13 9 20 13 15 17Z" />
      <path fill="#BE8B45" d="M25 15 42 1 34 20Z" />
      <path fill="#EBC26E" d="M25 15 42 1 30 18Z" />
      <path fill="#313747" d="M24 22 31 20 30 25 26 26Z" />
      <path fill="#C997A5" d="M28 36 37 26 45 32 41 39 32 40Z" />
      <path fill="#74596F" d="M36 32 41 33 38 36Z" />
    </>
  ),
} satisfies Record<AvatarId, React.ReactNode>;

export function StudentAvatar({ id }: { id: AvatarId }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      {avatars[id]}
    </svg>
  );
}
