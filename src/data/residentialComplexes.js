/**
 * Справочник жилых комплексов (ЖК).
 * Каждый ЖК связан с застройщиком, регионом и списком банков-партнёров.
 * 
 * Данные загружаются из public/residential-complexes.json (скрипт import-csv.js из sites.csv).
 */

/**
 * @typedef {Object} ResidentialComplex
 * @property {number} site_id - уникальный идентификатор ЖК из внешней системы
 * @property {string} site_name - название ЖК
 * @property {string} developerId - ID застройщика (из developers.js)
 * @property {string} regionId - ID региона (из regions.js)
 * @property {string[]} bankIds - список ID банков, работающих с этим ЖК
 */

/** @type {ResidentialComplex[]} */
export const residentialComplexes = [
  // Примеры ЖК (будут загружены из JSON)
  {
    site_id: 2977243,
    site_name: 'Утёс',
    developerId: 'pik',
    regionId: 'sverdlovsk',
    bankIds: ['alfa', 'vtb', 'sberbank', 'mkb', 'domrf', 'rosbank', 'sovcombank', 'gazprombank', 'rshb', 'raiffeisen', 'otkritie', 'psb'],
  },
  {
    site_id: 2969987,
    site_name: 'Первый Дубровский',
    developerId: 'pik',
    regionId: 'mo',
    bankIds: ['alfa', 'vtb', 'sberbank', 'mkb', 'domrf', 'rosbank', 'sovcombank', 'gazprombank', 'uralsib', 'raiffeisen', 'otkritie', 'rshb', 'psb', 'absolut'],
  },
  {
    site_id: 2977534,
    site_name: 'Univer City',
    developerId: 'setl-group',
    regionId: 'lo',
    bankIds: ['sberbank', 'alfa', 'sovcombank', 'absolut'],
  },
];

/**
 * Получить ЖК по site_id.
 */
export function getComplexBySiteId(siteId) {
  return residentialComplexes.find((c) => c.site_id === siteId) || null;
}

/**
 * Получить список ЖК по региону.
 */
export function getComplexesByRegion(regionId) {
  if (!regionId) return residentialComplexes;
  return residentialComplexes.filter((c) => c.regionId === regionId);
}

/**
 * Получить список ЖК по застройщику.
 */
export function getComplexesByDeveloper(developerId) {
  if (!developerId) return residentialComplexes;
  return residentialComplexes.filter((c) => c.developerId === developerId);
}

/**
 * Получить список ЖК по региону и застройщику.
 */
export function getComplexesByRegionAndDeveloper(regionId, developerId) {
  return residentialComplexes.filter((c) => {
    if (regionId && c.regionId !== regionId) return false;
    if (developerId && c.developerId !== developerId) return false;
    return true;
  });
}

/**
 * Получить список банков, работающих с ЖК.
 */
export function getBankIdsForComplex(siteId) {
  const complex = getComplexBySiteId(siteId);
  return complex ? complex.bankIds : [];
}

/**
 * Проверить, работает ли банк с данным ЖК.
 */
export function isBankAvailableForComplex(siteId, bankId) {
  const bankIds = getBankIdsForComplex(siteId);
  return bankIds.includes(bankId);
}

/**
 * Добавить или обновить ЖК в справочнике.
 * Используется при импорте из CSV.
 */
export function upsertComplex(complexData) {
  const existingIndex = residentialComplexes.findIndex(
    (c) => c.site_id === complexData.site_id
  );
  
  if (existingIndex >= 0) {
    // Обновить существующий
    residentialComplexes[existingIndex] = {
      ...residentialComplexes[existingIndex],
      ...complexData,
    };
  } else {
    // Добавить новый
    residentialComplexes.push(complexData);
  }
}
