import { AchievementTaskKey } from '../types/achievement.type';
import { ACHIEVEMENT_MODE_IDENTITY } from '../types/achievement.type';

export type AchievementCatalogTierSeed = {
  tier: number;
  requiredAmount: number;
  requiredTask: { en: string; ar: string };
  /** English asset name used to resolve rewardId (GameData) at seed time. */
  rewardAssetNameEn: string;
};

export type AchievementCatalogSeed = {
  taskKey: AchievementTaskKey;
  gameModeIdentity: string;
  name: { en: string; ar: string };
  requiredTask: { en: string; ar: string };
  tiers: AchievementCatalogTierSeed[];
};

/**
 * Static catalog for the 7 task families (Sultan X achievements v2).
 * rewardAssetNameEn is resolved to assetData + GameData.rewardId at seed time.
 */
export const ACHIEVEMENT_CATALOG_SEED: AchievementCatalogSeed[] = [
  {
    taskKey: AchievementTaskKey.WIN_DUELS,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
    name: {
      en: 'Win Drift Dual Matches',
      ar: 'اكسب مباريات الدريفت الثنائية',
    },
    requiredTask: { en: 'Win Duels', ar: 'اكسب المباريات الثنائية' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 1,
        requiredTask: {
          en: 'Win 1 Drift Duel Match',
          ar: 'اكسب مباراة ثنائية واحدةحدة',
        },
        rewardAssetNameEn: 'Al-Mutaharish',
      },
      {
        tier: 2,
        requiredAmount: 10,
        requiredTask: {
          en: 'Win 10 Drift Duel Matches',
          ar: 'اكسب 10 مباريات ثنائية',
        },
        rewardAssetNameEn: 'Al-Muqatil',
      },
      {
        tier: 3,
        requiredAmount: 50,
        requiredTask: {
          en: 'Win 50 Drift Duel Matches',
          ar: 'اكسب 50 مباراة ثنائية',
        },
        rewardAssetNameEn: 'Al-Amir',
      },
      {
        tier: 4,
        requiredAmount: 200,
        requiredTask: {
          en: 'Win 200 Drift Duel Matches',
          ar: 'اكسب 200 مباراة ثنائية',
        },
        rewardAssetNameEn: 'Al-Hakim',
      },
      {
        tier: 5,
        requiredAmount: 500,
        requiredTask: {
          en: 'Win 500 Drift Duel Matches',
          ar: 'اكسب 500 مباراة ثنائية',
        },
        rewardAssetNameEn: 'Malik Al-Maydan',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.WIN_IN_ROW,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.DriftDual,
    name: {
      en: 'Win Drift Duel Matches in a Row',
      ar: 'اكسب مباريات الدريفت الثنائية متتالياً',
    },
    requiredTask: { en: 'Win in a Row', ar: 'اكسب متتالياً' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 2,
        requiredTask: {
          en: 'Win 2 Drift Duel Matches in a Row',
          ar: 'اكسب مباراتين ثنائيتين متتاليتين',
        },
        rewardAssetNameEn: 'Al-Mutawajid',
      },
      {
        tier: 2,
        requiredAmount: 5,
        requiredTask: {
          en: 'Win 5 Drift Duel Matches in a Row',
          ar: 'اكسب 5 مباريات ثنائية متتالية',
        },
        rewardAssetNameEn: 'Al-Mutawahij',
      },
      {
        tier: 3,
        requiredAmount: 10,
        requiredTask: {
          en: 'Win 10 Drift Duel Matches in a Row',
          ar: 'اكسب 10 مباريات ثنائية متتالية',
        },
        rewardAssetNameEn: 'Al-Mustaishar',
      },
      {
        tier: 4,
        requiredAmount: 20,
        requiredTask: {
          en: 'Win 20 Drift Duel Matches in a Row',
          ar: 'اكسب 20 مباراة ثنائية متتالية',
        },
        rewardAssetNameEn: 'Al-Naar',
      },
      {
        tier: 5,
        requiredAmount: 50,
        requiredTask: {
          en: 'Win 50 Drift Duel Matches in a Row',
          ar: 'اكسب 50 مباراة ثنائية متتالية',
        },
        rewardAssetNameEn: 'Ibn Al-Layl',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.WIN_ELIMINATION,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
    name: {
      en: 'Win Elimination Matches',
      ar: 'اكسب مباريات الإقصاء',
    },
    requiredTask: { en: 'Win Elimination', ar: 'اكسب في الإقصاء' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 1,
        requiredTask: {
          en: 'Win 1 Elimination Match',
          ar: 'اكسب مباراة إقصاء واحدةحدة',
        },
        rewardAssetNameEn: 'Al-Najiy',
      },
      {
        tier: 2,
        requiredAmount: 10,
        requiredTask: {
          en: 'Win 10 Elimination Matches',
          ar: 'اكسب 10 مباريات إقصاء',
        },
        rewardAssetNameEn: 'Al-Baqi',
      },
      {
        tier: 3,
        requiredAmount: 50,
        requiredTask: {
          en: 'Win 50 Elimination Matches',
          ar: 'اكسب 50 مباراة إقصاء',
        },
        rewardAssetNameEn: 'Sahib Al-Ard',
      },
      {
        tier: 4,
        requiredAmount: 200,
        requiredTask: {
          en: 'Win 200 Elimination Matches',
          ar: 'اكسب 200 مباراة إقصاء',
        },
        rewardAssetNameEn: 'Qahir Al-Maydan',
      },
      {
        tier: 5,
        requiredAmount: 500,
        requiredTask: {
          en: 'Win 500 Elimination Matches',
          ar: 'اكسب 500 مباراة إقصاء',
        },
        rewardAssetNameEn: 'Akhir Al-Abtal',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.STAY_TOP_2,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.Eliminate,
    name: {
      en: 'Stay Top 2 in Elimination Matches',
      ar: 'ابقَ في أفضل 2 في مباريات الإقصاء',
    },
    requiredTask: {
      en: 'Stay Top 2 (full match)',
      ar: 'ابقَ في أفضل 2 (طوال المباراة)',
    },
    tiers: [
      {
        tier: 1,
        requiredAmount: 1,
        requiredTask: {
          en: 'Stay Top 2 for 1 Full Match',
          ar: 'ابقَ في أفضل 2 لمباراة كاملة واحدةحدة',
        },
        rewardAssetNameEn: 'Al-Haris',
      },
      {
        tier: 2,
        requiredAmount: 10,
        requiredTask: {
          en: 'Stay Top 2 for 10 Full Matches',
          ar: 'ابقَ في أفضل 2 لـ 10 مباريات كاملة',
        },
        rewardAssetNameEn: 'Al-Thabat',
      },
      {
        tier: 3,
        requiredAmount: 50,
        requiredTask: {
          en: 'Stay Top 2 for 50 Full Matches',
          ar: 'ابقَ في أفضل 2 لـ 50 مباراة كاملة',
        },
        rewardAssetNameEn: 'Al-Khatir',
      },
      {
        tier: 4,
        requiredAmount: 200,
        requiredTask: {
          en: 'Stay Top 2 for 200 Full Matches',
          ar: 'ابقَ في أفضل 2 لـ 200 مباراة كاملة',
        },
        rewardAssetNameEn: 'Al-Samt',
      },
      {
        tier: 5,
        requiredAmount: 500,
        requiredTask: {
          en: 'Stay Top 2 for 500 Full Matches',
          ar: 'ابقَ في أفضل 2 لـ 500 مباراة كاملة',
        },
        rewardAssetNameEn: 'Al-Ghaib',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.PHOTO_SNAPS,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
    name: { en: 'Take Photo Snaps', ar: 'التقط الصور' },
    requiredTask: { en: 'Photo Snaps', ar: 'التقط الصور' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 10,
        requiredTask: {
          en: 'Take 10 Photo Snaps',
          ar: 'التقط 10 صور',
        },
        rewardAssetNameEn: 'Al-Rasid',
      },
      {
        tier: 2,
        requiredAmount: 50,
        requiredTask: {
          en: 'Take 50 Photo Snaps',
          ar: 'التقط 50 صورة',
        },
        rewardAssetNameEn: 'Al-Musawwir',
      },
      {
        tier: 3,
        requiredAmount: 100,
        requiredTask: {
          en: 'Take 100 Photo Snaps',
          ar: 'التقط 100 صورة',
        },
        rewardAssetNameEn: 'Ain Al-Sahra',
      },
      {
        tier: 4,
        requiredAmount: 200,
        requiredTask: {
          en: 'Take 200 Photo Snaps',
          ar: 'التقط 200 صورة',
        },
        rewardAssetNameEn: 'Ain Al-Hakim',
      },
      {
        tier: 5,
        requiredAmount: 500,
        requiredTask: {
          en: 'Take 500 Photo Snaps',
          ar: 'التقط 500 صورة',
        },
        rewardAssetNameEn: 'Ain Al-Abad',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.WIN_MICRO_CHALLENGES,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
    name: { en: 'Win Micro Challenges', ar: 'اكسب التحديات الصغيرة' },
    requiredTask: { en: 'Win Micro Challenges', ar: 'اكسب التحديات الصغيرة' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 1,
        requiredTask: {
          en: 'Win 1 Micro Challenge',
          ar: 'اكسب تحدياً صغيراً واحداً',
        },
        rewardAssetNameEn: 'Al-Muhaddi',
      },
      {
        tier: 2,
        requiredAmount: 10,
        requiredTask: {
          en: 'Win 10 Micro Challenges',
          ar: 'اكسب 10 تحديات صغيرة',
        },
        rewardAssetNameEn: 'Al-Fakhr',
      },
      {
        tier: 3,
        requiredAmount: 50,
        requiredTask: {
          en: 'Win 50 Micro Challenges',
          ar: 'اكسب 50 تحدياً صغيراً',
        },
        rewardAssetNameEn: 'Al-Tahaddi',
      },
      {
        tier: 4,
        requiredAmount: 200,
        requiredTask: {
          en: 'Win 200 Micro Challenges',
          ar: 'اكسب 200 تحدٍ صغير',
        },
        rewardAssetNameEn: 'Al-Quwwa',
      },
      {
        tier: 5,
        requiredAmount: 500,
        requiredTask: {
          en: 'Win 500 Micro Challenges',
          ar: 'اكسب 500 تحدٍ صغير',
        },
        rewardAssetNameEn: 'Al-Sayyid',
      },
    ],
  },
  {
    taskKey: AchievementTaskKey.DRIFT_POINTS,
    gameModeIdentity: ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
    name: { en: 'Earn Drift Points', ar: 'اجمع نقاط الانجراف' },
    requiredTask: { en: 'Drift Points', ar: 'نقاط الانجراف' },
    tiers: [
      {
        tier: 1,
        requiredAmount: 100000,
        requiredTask: {
          en: 'Earn 100,000 Drift Points',
          ar: 'اجمع 100,000 نقطة انجراف',
        },
        rewardAssetNameEn: 'Al-Faras',
      },
      {
        tier: 2,
        requiredAmount: 500000,
        requiredTask: {
          en: 'Earn 500,000 Drift Points',
          ar: 'اجمع 500,000 نقطة انجراف',
        },
        rewardAssetNameEn: 'Al-Raml',
      },
      {
        tier: 3,
        requiredAmount: 1000000,
        requiredTask: {
          en: 'Earn 1,000,000 Drift Points',
          ar: 'اجمع 1,000,000 نقطة انجراف',
        },
        rewardAssetNameEn: 'Al-Masira',
      },
      {
        tier: 4,
        requiredAmount: 2000000,
        requiredTask: {
          en: 'Earn 2,000,000 Drift Points',
          ar: 'اجمع 2,000,000 نقطة انجراف',
        },
        rewardAssetNameEn: 'Al-Sahra',
      },
      {
        tier: 5,
        requiredAmount: 5000000,
        requiredTask: {
          en: 'Earn 5,000,000 Drift Points',
          ar: 'اجمع 5,000,000 نقطة انجراف',
        },
        rewardAssetNameEn: 'Faris Al-Sahra',
      },
    ],
  },
];
