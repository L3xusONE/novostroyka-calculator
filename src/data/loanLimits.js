/**
 * Региональные лимиты льготных ипотечных программ.
 * Актуальные данные на 2026 год.
 */

/**
 * Раскрывает объединённый регион в массив ID.
 * 'moscow-mo' -> ['moscow', 'mo'], 'spb-lo' -> ['spb', 'lo']
 */
function expandRegionId(regionId) {
  if (regionId === 'moscow-mo') return ['moscow', 'mo'];
  if (regionId === 'spb-lo') return ['spb', 'lo'];
  return [regionId];
}

/**
 * Регионы с повышенным лимитом семейной ипотеки (12 млн вместо 6 млн).
 */
export const FAMILY_HIGH_LIMIT_REGIONS = ['moscow', 'mo', 'spb', 'lo'];

/**
 * Регионы, исключённые из программы IT-ипотеки (Москва, МО, СПб, ЛО).
 */
export const IT_EXCLUDED_REGIONS = ['moscow', 'mo', 'spb', 'lo'];

/**
 * Регионы ДФО и Арктической зоны, где доступна дальневосточная/арктическая ипотека.
 */
export const FAR_EAST_REGIONS = [
  'sakha',        // Республика Саха (Якутия)
  'kamchatka',    // Камчатский край
  'primorsky',    // Приморский край
  'khabarovsk',   // Хабаровский край
  'amur',         // Амурская область
  'magadan',      // Магаданская область
  'sakhalin',     // Сахалинская область
  'jewish-ao',    // Еврейская автономная область
  'chukotka',     // Чукотский автономный округ
  'buryatia',     // Республика Бурятия
  'zabaykalsky',  // Забайкальский край
];

/**
 * Регионы Арктической зоны (дополнительно к ДФО).
 */
export const ARCTIC_REGIONS = [
  'murmansk',     // Мурманская область
  'arkhangelsk',  // Архангельская область
  'karelia',      // Республика Карелия (частично)
  'komi',         // Республика Коми (частично)
  'nenets',       // Ненецкий автономный округ
  'yamalo-nenets', // Ямало-Ненецкий автономный округ
  'krasnoyarsk',  // Красноярский край (частично — Норильск, Таймыр)
];

/**
 * Лимиты по льготным ипотечным программам.
 */
export const subsidizedLoanLimits = {
  /**
   * Семейная ипотека.
   * - Москва, МО, СПб, ЛО: до 12 млн руб.
   * - Остальные регионы: до 6 млн руб.
   * - Ставка: 6% годовых.
   * - Требования: дети до 7 лет или ребёнок-инвалид до 18 лет, или 2+ детей до 18 лет.
   */
  family: {
    id: 'family',
    name: 'Семейная ипотека',
    highLimitRegions: FAMILY_HIGH_LIMIT_REGIONS,
    highLimit: 12_000_000,
    defaultLimit: 6_000_000,
    rate: 0.06,
    minDownPaymentPercent: 20.1,
  },

  /**
   * IT-ипотека.
   * - Москва и СПб: программа недоступна.
   * - Остальные регионы: до 9 млн руб.
   * - Ставка: 6% годовых.
   * - Требования: работа в аккредитованной IT-компании, доход от 90-150 тыс. руб.
   */
  it: {
    id: 'it',
    name: 'IT-ипотека',
    excludedRegions: IT_EXCLUDED_REGIONS,
    defaultLimit: 9_000_000,
    rate: 0.06,
    minDownPaymentPercent: 20.1,
  },

  /**
   * Дальневосточная и арктическая ипотека.
   * - Только для ДФО и Арктической зоны.
   * - Площадь < 60 м²: до 6 млн руб.
   * - Площадь >= 60 м²: до 9 млн руб.
   * - Ставка: 2% годовых.
   * - Требования: молодые семьи до 36 лет или работники образования/медицины/ОПК.
   */
  farEast: {
    id: 'farEast',
    name: 'Дальневосточная и арктическая ипотека',
    availableRegions: [...FAR_EAST_REGIONS, ...ARCTIC_REGIONS],
    defaultLimit: 6_000_000,
    extendedLimit: 9_000_000, // для площади >= 60 м²
    areaThreshold: 60,        // м², порог для повышенного лимита
    rate: 0.02,
    minDownPaymentPercent: 20.1,
  },
};

/**
 * Получить эффективный лимит для льготной программы по региону.
 * @param {string} programType - 'family' | 'it' | 'farEast'
 * @param {string} regionId - ID региона (может быть объединённым: 'moscow-mo', 'spb-lo')
 * @param {number} [area] - площадь квартиры (для дальневосточной ипотеки)
 * @returns {number|null} - лимит в рублях или null если программа недоступна
 */
export function getSubsidizedLimit(programType, regionId, area = null) {
  const config = subsidizedLoanLimits[programType];
  if (!config) return null;
  
  const expandedRegions = expandRegionId(regionId);

  // Семейная ипотека
  if (programType === 'family') {
    // Если любой из регионов в списке высоких лимитов
    if (expandedRegions.some((r) => config.highLimitRegions.includes(r))) {
      return config.highLimit;
    }
    return config.defaultLimit;
  }

  // IT-ипотека
  if (programType === 'it') {
    // Если любой из регионов исключён — программа недоступна
    if (expandedRegions.some((r) => config.excludedRegions.includes(r))) {
      return null; // программа недоступна
    }
    return config.defaultLimit;
  }

  // Дальневосточная ипотека
  if (programType === 'farEast') {
    // Если хотя бы один из регионов в списке доступных
    if (!expandedRegions.some((r) => config.availableRegions.includes(r))) {
      return null; // программа недоступна
    }
    if (area != null && area >= config.areaThreshold) {
      return config.extendedLimit;
    }
    return config.defaultLimit;
  }

  return null;
}

/**
 * Проверить, доступна ли льготная программа в регионе.
 * @param {string} programType - 'family' | 'it' | 'farEast'
 * @param {string} regionId - ID региона (может быть объединённым: 'moscow-mo', 'spb-lo')
 * @returns {boolean}
 */
export function isSubsidizedProgramAvailable(programType, regionId) {
  const config = subsidizedLoanLimits[programType];
  if (!config) return false;
  
  const expandedRegions = expandRegionId(regionId);

  if (programType === 'it') {
    // Если любой из регионов исключён — программа недоступна
    return !expandedRegions.some((r) => config.excludedRegions.includes(r));
  }

  if (programType === 'farEast') {
    // Если хотя бы один регион в списке доступных
    return expandedRegions.some((r) => config.availableRegions.includes(r));
  }

  // Семейная ипотека доступна везде
  return true;
}

/**
 * Определить тип льготной программы по названию.
 * @param {string} programName - название программы
 * @returns {'family'|'it'|'farEast'|null}
 */
export function detectSubsidizedProgramType(programName) {
  if (!programName) return null;
  const lower = programName.toLowerCase();
  
  if (lower.includes('семейн')) return 'family';
  if (lower.includes('it') || lower.includes('ит-') || lower.includes('для it')) return 'it';
  if (lower.includes('дальневосточн') || lower.includes('арктич')) return 'farEast';
  
  return null;
}

/**
 * Получить все доступные льготные программы для региона.
 * @param {string} regionId - ID региона
 * @returns {Array<{type: string, limit: number, rate: number}>}
 */
export function getAvailableSubsidizedPrograms(regionId) {
  const programs = [];
  
  for (const [type, config] of Object.entries(subsidizedLoanLimits)) {
    const limit = getSubsidizedLimit(type, regionId);
    if (limit != null) {
      programs.push({
        type,
        name: config.name,
        limit,
        rate: config.rate,
        minDownPaymentPercent: config.minDownPaymentPercent,
      });
    }
  }
  
  return programs;
}
