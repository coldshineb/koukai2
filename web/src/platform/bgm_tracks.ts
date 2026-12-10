// Runtime track routing; matching evidence and original call sites: docs/bgm_mapping.md.
export interface BgmGaidenOverlay {
  songs?: Record<string, string | null>;
  once?: readonly number[];
}

export const MAIN_BGM: {
  songs: Record<string, string | null | undefined>;
  packs: { cd30: Record<string, string | undefined> };
  once: readonly number[];
} = {
  songs: {
    0: "ps1_01.mp3",
    1: "ps1_23.mp3",
    2: "ps1_24.mp3",
    3: "ps1_02.mp3",
    4: "ps1_04.mp3",
    5: "ps1_06.mp3",
    6: "ps1_05.mp3",
    7: "ps1_09.mp3",
    8: "ps1_07.mp3",
    9: "ps1_08.mp3",
    10: "ps1_03.mp3",
    11: "ps1_16.mp3",
    12: "ps1_19.mp3",
    13: "ps1_20.mp3",
    14: "ps1_22.mp3",
    15: "ps1_21.mp3",
    16: "ps1_11.mp3",
    17: "ps1_14.mp3",
    18: "ps1_15.mp3",
    19: "ps1_10.mp3",
    20: "ps1_25.mp3",
    21: "ps1_13.mp3",
    22: null,
    23: null,
  },
  packs: {
    cd30: {
      0: "cd30/cd30_01.mp3",
      2: "cd30/cd30_12.mp3",
      3: "cd30/cd30_02.mp3",
      4: "cd30/cd30_02.mp3",
      5: "cd30/cd30_03.mp3",
      10: "cd30/cd30_09.mp3",
      11: "cd30/cd30_06.mp3",
      12: "cd30/cd30_05.mp3",
      13: "cd30/cd30_04.mp3",
      14: "cd30/cd30_07.mp3",
      16: "cd30/cd30_08.mp3",
      18: "cd30/cd30_10.mp3",
      19: "cd30/cd30_11.mp3",
    },
  },
  once: [21],
};

export const GAIDEN_BGM = {
  songs: {
    0: "cd30/cd30_02.mp3",
    1: "gaiden/gd_01_miranda.mp3",
    2: "gaiden/gd_02_salvador.mp3",
    3: "cd30/cd30_04.mp3",
    4: "cd30/cd30_05.mp3",
    5: "cd30/cd30_06.mp3",
    6: "cd30/cd30_07.mp3",
    7: "cd30/cd30_09.mp3",
    8: "cd30/cd30_08.mp3",
    9: "cd30/cd30_10.mp3",
    10: "cd30/cd30_11.mp3",
    11: "cd30/cd30_12.mp3",
    12: "gaiden/gd_12_bad_end.mp3",
    13: "gaiden/gd_13_pirate_hq.mp3",
  },
  once: [12],
} satisfies BgmGaidenOverlay;
