import { defaultMortgagePrograms, installments, promotions } from './data/programs.js';
import {
  FAMILY_HIGH_LIMIT_REGIONS,
  IT_EXCLUDED_REGIONS,
  FAR_EAST_REGIONS,
  ARCTIC_REGIONS,
  subsidizedLoanLimits,
  getSubsidizedLimit,
  isSubsidizedProgramAvailable,
  detectSubsidizedProgramType,
} from './data/loanLimits.js';

/** Регионы с лимитом семейной ипотеки 12 млн (Москва, МО, СПб, ЛО). В остальных — 6 млн. */
export const FAMILY_HIGH_LIMIT_REGION_IDS = FAMILY_HIGH_LIMIT_REGIONS;

/** Регионы ДФО и Арктики, где доступна дальневосточная ипотека. */
export const FAR_EAST_REGION_IDS = [...FAR_EAST_REGIONS, ...ARCTIC_REGIONS];

/** Регионы, исключённые из IT-ипотеки (Москва и СПб). */
export const IT_EXCLUDED_REGION_IDS = IT_EXCLUDED_REGIONS;

/** Для обратной совместимости. */
export const mortgagePrograms = defaultMortgagePrograms;

function isFarEastProgram(program) {
  const name = (program.name || '').toLowerCase();
  return /дальневосточн|арктич/i.test(name);
}

function isFamilyProgram(program) {
  return !!program.requiresChildren;
}

function isITProgram(program) {
  const name = (program.name || '').toLowerCase();
  return /it|ит-|для it|it-специалист/i.test(name);
}

/**
 * Определить тип льготной программы.
 * @returns {'family'|'it'|'farEast'|'standard'|null}
 */
export function getProgramType(program) {
  if (isFamilyProgram(program)) return 'family';
  if (isITProgram(program)) return 'it';
  if (isFarEastProgram(program)) return 'farEast';
  // Проверка по названию через detectSubsidizedProgramType
  const detected = detectSubsidizedProgramType(program.name);
  if (detected) return detected;
  return 'standard';
}

/**
 * Проверить, является ли программа льготной (с гос. поддержкой).
 */
export function isSubsidizedProgram(program) {
  const type = getProgramType(program);
  return type === 'family' || type === 'it' || type === 'farEast';
}

/**
 * Получить эффективный лимит кредита для программы с учётом региона.
 * @param {Object} program - ипотечная программа
 * @param {string} regionId - ID региона
 * @param {number} [area] - площадь квартиры (для дальневосточной ипотеки)
 * @returns {number|null} - лимит или null если программа недоступна в регионе
 */
function getEffectiveMaxLoan(program, regionId, area = null) {
  const programType = getProgramType(program);
  
  // Для льготных программ используем региональные лимиты
  if (programType === 'family') {
    if (regionId == null) return program.maxLoan ?? subsidizedLoanLimits.family.highLimit;
    return getSubsidizedLimit('family', regionId);
  }
  
  if (programType === 'it') {
    if (regionId == null) return program.maxLoan ?? subsidizedLoanLimits.it.defaultLimit;
    const limit = getSubsidizedLimit('it', regionId);
    // IT-ипотека недоступна в Москве и СПб
    if (limit === null) return null;
    return limit;
  }
  
  if (programType === 'farEast') {
    if (regionId == null) return program.maxLoan ?? subsidizedLoanLimits.farEast.extendedLimit;
    return getSubsidizedLimit('farEast', regionId, area);
  }
  
  // Для стандартных программ — лимит из программы
  return program.maxLoan;
}

/**
 * Парсит ввод первоначального взноса: число в рублях или "30%".
 */
export function parseDownPayment(input, price) {
  const s = String(input).trim().replace(/\s/g, '');
  if (s.endsWith('%')) {
    const percent = Number(s.slice(0, -1));
    if (Number.isFinite(percent) && percent >= 0 && percent < 100) {
      return Math.round((price * percent) / 100);
    }
  }
  const num = Number(s.replace(/\D/g, ''));
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

/**
 * Аннуитетный платёж в месяц.
 * Платёж = C * [r * (1+r)^n] / [(1+r)^n - 1]
 */
export function annuityPayment(principal, annualRate, years) {
  if (principal <= 0 || years <= 0) return 0;
  const n = years * 12;
  const r = annualRate / 12;
  if (r === 0) return principal / n;
  const factor = Math.pow(1 + r, n);
  return principal * (r * factor) / (factor - 1);
}

/**
 * Форматирование числа как денег (руб.).
 */
export function formatMoney(value) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'decimal',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value)) + ' ₽';
}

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
 * Проверка, доступна ли программа в регионе (региональные ограничения).
 */
function isProgramAvailableInRegion(program, regionId) {
  if (regionId == null) return true;
  
  const programType = getProgramType(program);
  const expandedRegions = expandRegionId(regionId);
  
  // Дальневосточная — только в ДФО/Арктика
  if (programType === 'farEast') {
    return expandedRegions.some((r) => FAR_EAST_REGION_IDS.includes(r));
  }
  
  // IT-ипотека — исключены Москва и СПб
  if (programType === 'it') {
    // Если любой из регионов исключён — программа недоступна
    return !expandedRegions.some((r) => IT_EXCLUDED_REGION_IDS.includes(r));
  }
  
  return true;
}

/**
 * Проверка, подходит ли ипотечная программа под условия.
 * regionId — для дальневосточной (только ДФО/Арктика), IT (исключены Москва/СПб), семейной (12 млн / 6 млн по региону).
 * @param {number} [area] - площадь квартиры для дальневосточной ипотеки
 */
function matchMortgage(program, price, downPayment, years, hasChildren, regionId = null, area = null) {
  const loanAmount = price - downPayment;
  if (loanAmount <= 0) return false;
  
  // Проверка региональной доступности
  if (!isProgramAvailableInRegion(program, regionId)) return false;
  
  const downPercent = (downPayment / price) * 100;
  const minDown = program.minDownPaymentPercent ?? 0;
  if (downPercent < minDown) return false;
  if (program.requiresChildren && !hasChildren) return false;
  
  const effectiveMaxLoan = getEffectiveMaxLoan(program, regionId, area);
  // Если лимит null — программа недоступна в регионе
  if (effectiveMaxLoan === null) return false;
  if (effectiveMaxLoan != null && loanAmount > effectiveMaxLoan) return false;
  
  if (program.minTermYears != null && years < program.minTermYears) return false;
  if (program.maxTermYears != null && years > program.maxTermYears) return false;
  const maxPrice = program.maxPriceMoscow ?? program.maxPrice;
  if (maxPrice != null && price > maxPrice) return false;
  return true;
}

/**
 * Полная стоимость кредита (ПСК), % годовых — по упрощённой формуле.
 */
export function fullCostOfCredit(loanAmount, totalToRepay, years) {
  if (loanAmount <= 0 || years <= 0) return null;
  const ratio = totalToRepay / loanAmount;
  if (ratio <= 0) return null;
  const pskAnnual = Math.pow(ratio, 1 / years) - 1;
  return Number((pskAnnual * 100).toFixed(2));
}

/**
 * Расчёт по ипотеке: платёж, переплата, итого, ПСК.
 */
export function calcMortgage(program, price, downPayment, years) {
  const loanAmount = price - downPayment;
  const monthly = annuityPayment(loanAmount, program.rate, years);
  const totalPaid = monthly * years * 12;
  const overpayment = totalPaid - loanAmount;
  const psk = fullCostOfCredit(loanAmount, totalPaid, years);
  return {
    program,
    loanAmount,
    monthlyPayment: monthly,
    overpayment,
    totalToRepay: totalPaid,
    pskPercent: psk,
  };
}

/**
 * Расчёт комбинированной ипотеки: льготная часть + рыночная часть.
 * Позволяет взять кредит больше лимита льготной программы, уменьшая первоначальный взнос.
 * 
 * @param {Object} subsidizedProgram - льготная программа (семейная, IT, дальневосточная)
 * @param {Object} marketProgram - рыночная программа
 * @param {number} price - стоимость квартиры
 * @param {number} downPayment - первоначальный взнос
 * @param {number} years - срок кредита
 * @param {number} subsidizedLimit - лимит льготной программы
 * @returns {Object|null} - результат расчёта или null если комбинация невозможна
 */
export function calcCombinedMortgage(subsidizedProgram, marketProgram, price, downPayment, years, subsidizedLimit) {
  const totalLoan = price - downPayment;
  if (totalLoan <= 0) return null;
  
  // Льготная часть — максимум до лимита
  const subsidizedLoan = Math.min(totalLoan, subsidizedLimit);
  
  // Рыночная часть — остаток
  const marketLoan = totalLoan - subsidizedLoan;
  
  // Если рыночная часть = 0, это обычная льготная ипотека
  if (marketLoan <= 0) {
    return null;
  }
  
  // Расчёт по льготной части
  const subsidizedMonthly = annuityPayment(subsidizedLoan, subsidizedProgram.rate, years);
  const subsidizedTotalPaid = subsidizedMonthly * years * 12;
  const subsidizedOverpayment = subsidizedTotalPaid - subsidizedLoan;
  
  // Расчёт по рыночной части
  const marketMonthly = annuityPayment(marketLoan, marketProgram.rate, years);
  const marketTotalPaid = marketMonthly * years * 12;
  const marketOverpayment = marketTotalPaid - marketLoan;
  
  // Суммарные показатели
  const combinedMonthly = subsidizedMonthly + marketMonthly;
  const combinedTotalPaid = subsidizedTotalPaid + marketTotalPaid;
  const combinedOverpayment = subsidizedOverpayment + marketOverpayment;
  
  // Средневзвешенная ставка
  const weightedRate = (subsidizedLoan * subsidizedProgram.rate + marketLoan * marketProgram.rate) / totalLoan;
  
  // ПСК по комбинированной ипотеке
  const combinedPsk = fullCostOfCredit(totalLoan, combinedTotalPaid, years);
  
  return {
    isCombined: true,
    
    // Льготная часть
    subsidizedPart: {
      program: subsidizedProgram,
      loanAmount: subsidizedLoan,
      monthlyPayment: subsidizedMonthly,
      overpayment: subsidizedOverpayment,
      totalToRepay: subsidizedTotalPaid,
    },
    
    // Рыночная часть
    marketPart: {
      program: marketProgram,
      loanAmount: marketLoan,
      monthlyPayment: marketMonthly,
      overpayment: marketOverpayment,
      totalToRepay: marketTotalPaid,
    },
    
    // Комбинированные показатели
    combined: {
      totalLoan,
      monthlyPayment: combinedMonthly,
      overpayment: combinedOverpayment,
      totalToRepay: combinedTotalPaid,
      weightedRate,
      pskPercent: combinedPsk,
    },
    
    // Для сравнения: если бы взяли всё по рыночной ставке
    comparison: {
      pureMarketMonthly: annuityPayment(totalLoan, marketProgram.rate, years),
      pureMarketOverpayment: annuityPayment(totalLoan, marketProgram.rate, years) * years * 12 - totalLoan,
      savings: annuityPayment(totalLoan, marketProgram.rate, years) * years * 12 - combinedTotalPaid,
    },
  };
}

/**
 * Получить варианты комбинированной ипотеки.
 * Ищет льготные программы и комбинирует их с рыночными, если сумма кредита превышает лимит.
 * 
 * @param {number} price - стоимость квартиры
 * @param {number} downPayment - первоначальный взнос
 * @param {number} years - срок кредита
 * @param {boolean} hasChildren - есть ли дети
 * @param {Array} programsList - список программ
 * @param {string} regionId - ID региона
 * @param {number} [area] - площадь квартиры
 * @returns {Array} - список комбинированных вариантов
 */
export function getCombinedMortgageResults(price, downPayment, years, hasChildren, programsList = null, regionId = null, area = null) {
  const list = programsList ?? defaultMortgagePrograms;
  const totalLoan = price - downPayment;
  if (totalLoan <= 0) return [];
  
  const results = [];
  
  // Найти льготные программы
  const subsidizedPrograms = list.filter((p) => {
    const type = getProgramType(p);
    if (type === 'standard') return false;
    if (!isProgramAvailableInRegion(p, regionId)) return false;
    if (p.requiresChildren && !hasChildren) return false;
    return true;
  });
  
  // Найти рыночные программы
  const marketPrograms = list.filter((p) => {
    const type = getProgramType(p);
    return type === 'standard' && p.rate > 0.1; // рыночная ставка > 10%
  });
  
  if (marketPrograms.length === 0) return [];
  
  // Выбрать лучшую рыночную программу (с минимальной ставкой)
  const bestMarket = marketPrograms.reduce((best, p) => 
    (p.rate < best.rate) ? p : best
  , marketPrograms[0]);
  
  for (const subsidized of subsidizedPrograms) {
    const limit = getEffectiveMaxLoan(subsidized, regionId, area);
    if (limit === null) continue;
    
    // Комбинация имеет смысл только если сумма кредита > лимита
    if (totalLoan <= limit) continue;
    
    // Проверяем минимальный ПВ
    const minDownPercent = Math.max(
      subsidized.minDownPaymentPercent ?? 0,
      bestMarket.minDownPaymentPercent ?? 0
    );
    const actualDownPercent = (downPayment / price) * 100;
    if (actualDownPercent < minDownPercent) continue;
    
    const combined = calcCombinedMortgage(subsidized, bestMarket, price, downPayment, years, limit);
    if (combined) {
      results.push(combined);
    }
  }
  
  // Сортировать по суммарному платежу
  return results.sort((a, b) => a.combined.monthlyPayment - b.combined.monthlyPayment);
}

/**
 * Рассчитать минимальный первоначальный взнос при комбинированной ипотеке.
 * @param {number} price - стоимость квартиры
 * @param {number} subsidizedLimit - лимит льготной программы
 * @param {number} marketMaxLoan - максимальная сумма рыночного кредита (или null)
 * @param {number} subsidizedMinDownPercent - мин. ПВ% льготной программы
 * @param {number} marketMinDownPercent - мин. ПВ% рыночной программы
 * @returns {number} - минимальный ПВ в рублях
 */
export function getMinDownPaymentForCombined(price, subsidizedLimit, marketMaxLoan, subsidizedMinDownPercent, marketMinDownPercent) {
  // Максимальная сумма кредита = льготный лимит + рыночный лимит
  const maxMarket = marketMaxLoan ?? Infinity;
  const maxTotalLoan = subsidizedLimit + maxMarket;
  
  // Минимальный ПВ по процентам
  const minByPercent = Math.max(subsidizedMinDownPercent, marketMinDownPercent);
  const minDownByPercent = (price * minByPercent) / 100;
  
  // Минимальный ПВ по лимиту суммы
  const minDownByLimit = Math.max(0, price - maxTotalLoan);
  
  return Math.max(minDownByPercent, minDownByLimit);
}

/**
 * Подходящие ипотечные программы и их расчёты.
 * @param {string} regionId — регион покупки (для дальневосточной и лимитов семейной).
 */
export function getMortgageResults(price, downPayment, years, hasChildren, programsList = null, regionId = null) {
  const list = programsList ?? defaultMortgagePrograms;
  const results = [];
  for (const program of list) {
    if (!matchMortgage(program, price, downPayment, years, hasChildren, regionId)) continue;
    results.push(calcMortgage(program, price, downPayment, years));
  }
  // Сортировка: сначала программы от застройщика (isSpecial), затем по ставке
  return results.sort((a, b) => {
    // Программы от застройщика — в начало
    const aSpecial = a.program.isSpecial ? 0 : 1;
    const bSpecial = b.program.isSpecial ? 0 : 1;
    if (aSpecial !== bSpecial) return aSpecial - bSpecial;
    // Затем сортируем по ставке (меньшая ставка — выше)
    return a.program.rate - b.program.rate;
  });
}

/**
 * Подходящие рассрочки (по мин. взносу и сроку).
 */
export function getInstallmentResults(price, downPayment, termYears) {
  const downPercent = (downPayment / price) * 100;
  const termMonths = termYears * 12;
  return installments.filter(
    (inst) =>
      downPercent >= inst.minDownPaymentPercent &&
      (inst.termMonths <= termMonths || termMonths >= 12)
  );
}

/**
 * Расчёт графика рассрочки (упрощённо: равные платежи).
 */
export function getInstallmentSchedule(price, downPayment, termMonths) {
  const rest = price - downPayment;
  const monthly = termMonths > 0 ? rest / termMonths : 0;
  return { monthly, total: price };
}

/**
 * Подходящие акции по цене и взносу.
 */
export function getPromotionResults(price, downPayment) {
  const downPercent = (downPayment / price) * 100;
  return promotions.filter((p) => {
    if (p.minPrice != null && price < p.minPrice) return false;
    if (p.condition && p.condition.includes('30%') && downPercent < 30) return false;
    return true;
  });
}

/**
 * Лимиты по программам при заданных сроке и наличии детей (без привязки к цене/ПВ).
 * Используется для подсказок и ограничений слайдеров.
 */
function programAllowsTerm(program, years) {
  if (program.minTermYears != null && years < program.minTermYears) return false;
  if (program.maxTermYears != null && years > program.maxTermYears) return false;
  return true;
}

/**
 * Лимиты с учётом региона: дальневосточная только в ДФО, IT — исключены Москва/СПб, семейная — 12/6 млн по региону.
 */
export function getProgramLimits(termYears, hasChildren, programsList = null, regionId = null, area = null) {
  const list = programsList ?? defaultMortgagePrograms;
  const filtered = list.filter((p) => {
    if (!(!p.requiresChildren || hasChildren)) return false;
    if (!programAllowsTerm(p, termYears)) return false;
    // Проверка региональной доступности
    if (!isProgramAvailableInRegion(p, regionId)) return false;
    return true;
  });
  let maxLoan = null;
  let minDownPaymentPercent = 0;
  for (const p of filtered) {
    const effective = getEffectiveMaxLoan(p, regionId, area);
    // Пропускаем если программа недоступна в регионе (effective === null)
    if (effective === null) continue;
    if (effective != null) {
      maxLoan = maxLoan == null ? effective : Math.max(maxLoan, effective);
    }
    const minDown = p.minDownPaymentPercent ?? 0;
    if (minDown > minDownPaymentPercent) minDownPaymentPercent = minDown;
  }
  return {
    maxLoan,
    minDownPaymentPercent,
    programCount: filtered.length,
  };
}

/**
 * Фильтр программ по региону и застройщику (для списка из JSON).
 * developerName — название застройщика; если пустое, фильтр не применяется.
 */
export function filterProgramsByContext(programsList, regionId, developerId, developerName) {
  let list = programsList;
  if (developerId && developerName) {
    const nameLower = developerName.toLowerCase();
    list = list.filter(
      (p) =>
        (p.developer && p.developer.toLowerCase().includes(nameLower)) ||
        (p.source && p.source.toLowerCase().includes(nameLower)) ||
        (p.bankName && p.bankName.toLowerCase().includes(nameLower))
    );
  }
  return list;
}

/**
 * Фильтр программ по списку банков (для выбранного ЖК).
 * @param {Array} programsList - список программ
 * @param {string[]} bankIds - список ID банков
 * @param {import('./data/banks.js').normalizeBankName} normalizeFn - функция нормализации названия банка
 * @returns {Array} - отфильтрованный список программ
 */
export function filterProgramsByBanks(programsList, bankIds, normalizeFn = null) {
  if (!bankIds || bankIds.length === 0) return programsList;
  
  // Создаём Set для быстрого поиска O(1)
  const bankIdsSet = new Set(bankIds.map(b => b.toLowerCase()));
  
  return programsList.filter((p) => {
    // Для дефолтных программ (без isSpecial и без bankName) — это общие программы, показываем
    if (!p.isSpecial && !p.bankName) return true;
    
    // Если в программе указан bankName, проверяем его
    if (p.bankName) {
      // Попробовать нормализовать название банка
      if (normalizeFn) {
        const normalizedId = normalizeFn(p.bankName);
        // Быстрый поиск через Set
        if (normalizedId && bankIdsSet.has(normalizedId.toLowerCase())) return true;
      }
      // Проверить по подстроке (для банков вроде "ВТБ", "Сбербанк")
      const bankLower = p.bankName.toLowerCase();
      for (const bankId of bankIds) {
        const bankIdLower = bankId.toLowerCase();
        if (bankLower.includes(bankIdLower) || bankIdLower.includes(bankLower)) return true;
      }
      // bankName указан, но не совпал — не показываем
      return false;
    }
    
    // Если в программе указан source (источник), но нет bankName — проверяем source
    if (p.source) {
      const sourceLower = p.source.toLowerCase();
      // Сначала точное совпадение через Set
      if (bankIdsSet.has(sourceLower)) return true;
      // Затем подстроки
      for (const bankId of bankIds) {
        const bankIdLower = bankId.toLowerCase();
        if (sourceLower.includes(bankIdLower)) return true;
      }
      return false;
    }
    
    return false;
  });
}

/**
 * Фильтр программ по региону — исключает недоступные программы.
 * @param {Array} programsList - список программ
 * @param {string} regionId - ID региона
 * @returns {Array} - отфильтрованный список программ
 */
export function filterProgramsByRegion(programsList, regionId) {
  if (!regionId) return programsList;
  
  return programsList.filter((p) => isProgramAvailableInRegion(p, regionId));
}

/**
 * Нормализация названия застройщика для сравнения.
 */
function normalizeDeveloperForMatch(developerStr) {
  if (!developerStr) return '';
  return developerStr
    .toLowerCase()
    .replace(/\s*\(!!!\)\s*/g, '')  // убираем (!!!)
    .replace(/\s*\([^)]*\)\s*/g, '') // убираем любые скобки
    .trim();
}

/**
 * Проверить, соответствует ли программа застройщику ЖК.
 * Для специальных программ (isSpecial) проверяем поле developer.
 * Для стандартных программ — пропускаем (они общие).
 */
function matchesDeveloper(program, developerId) {
  // Стандартные программы (не от застройщика) — показываем всем
  if (!program.isSpecial) return true;
  
  // Для специальных программ проверяем developer
  if (!program.developer) return true; // нет данных — показываем
  
  const programDev = normalizeDeveloperForMatch(program.developer);
  
  // Маппинг developerId на возможные названия в программах
  const developerMappings = {
    'pik': ['пик'],
    'lsr': ['лср'],
    'samolyot': ['самолёт', 'самолет'],
    'a101': ['а101', 'a101'],
    'setl-group': ['setl', 'сетл'],
    'inteko': ['интеко'],
    'donstroy': ['донстрой'],
    'level-group': ['level', 'левел'],
    'talan': ['талан'],
    'granel': ['гранель'],
    'kortros': ['кортрос'],
    'etalon': ['эталон'],
    'fsk': ['фск'],
  };
  
  const possibleNames = developerMappings[developerId] || [];
  
  // Проверяем совпадение
  for (const name of possibleNames) {
    if (programDev.includes(name)) return true;
  }
  
  // Если developerId не в маппинге, сравниваем напрямую
  if (possibleNames.length === 0 && developerId) {
    return programDev.includes(developerId.toLowerCase());
  }
  
  return false;
}

/**
 * Проверить, доступна ли программа для конкретного ЖК.
 * @param {Object} program - ипотечная программа
 * @param {Object} complex - данные ЖК (regionId, bankIds, developerId, site_id)
 * @param {Function} [normalizeBankFn] - функция нормализации названия банка
 * @returns {boolean} - true если программа доступна для этого ЖК
 */
export function isProgramAvailableForComplex(program, complex, normalizeBankFn = null) {
  if (!complex) return false;
  
  // Проверка региона
  if (complex.regionId && !isProgramAvailableInRegion(program, complex.regionId)) {
    return false;
  }

  // Спец-программы с авторитетной привязкой из исходных данных
  // (siteIds — точные ЖК, developerIds — числовые ID застройщиков).
  // Если такая привязка есть — она замещает фуззи-матчинг по тексту
  // застройщика, который иначе ложно отбрасывал программы из-за того, что
  // normalizeDeveloperName сваливает большинство застройщиков
  // (MR Group, Sminex и т.п.) в developerId='other'.
  if (program.isSpecial) {
    const hasSiteIds = Array.isArray(program.siteIds) && program.siteIds.length > 0;
    const hasDevIds = Array.isArray(program.developerIds) && program.developerIds.length > 0;
    if (hasSiteIds || hasDevIds) {
      const matchSite = hasSiteIds && complex.site_id != null
        && program.siteIds.includes(complex.site_id);
      const matchDev = hasDevIds && complex.developer_id != null
        && program.developerIds.includes(complex.developer_id);
      return matchSite || matchDev;
    }
  }

  // Проверка застройщика для специальных программ (легаси-фуззи по тексту)
  if (!matchesDeveloper(program, complex.developerId)) {
    return false;
  }
  
  // Проверка банка
  if (complex.bankIds && complex.bankIds.length > 0) {
    // Для дефолтных программ (без isSpecial и без bankName) — доступны везде
    if (!program.isSpecial && !program.bankName) {
      return true;
    }
    
    // Кэшируем Set для быстрого поиска (O(1) вместо O(B) для точных совпадений)
    if (!complex._bankIdsSet) {
      complex._bankIdsSet = new Set(complex.bankIds.map(b => b.toLowerCase()));
    }
    
    // Проверяем bankName
    if (program.bankName) {
      if (normalizeBankFn) {
        const normalizedId = normalizeBankFn(program.bankName);
        // Быстрый поиск через Set (O(1))
        if (normalizedId && complex._bankIdsSet.has(normalizedId.toLowerCase())) return true;
      }
      // Проверить по подстроке (остаётся O(B), но выполняется реже)
      const bankLower = program.bankName.toLowerCase();
      for (const bankId of complex.bankIds) {
        const bankIdLower = bankId.toLowerCase();
        if (bankLower.includes(bankIdLower) || bankIdLower.includes(bankLower)) return true;
      }
      return false;
    }
    
    // Проверяем source
    if (program.source) {
      const sourceLower = program.source.toLowerCase();
      // Сначала проверяем точное совпадение через Set
      if (complex._bankIdsSet.has(sourceLower)) return true;
      // Затем проверяем по подстроке
      for (const bankId of complex.bankIds) {
        const bankIdLower = bankId.toLowerCase();
        if (sourceLower.includes(bankIdLower)) return true;
      }
      return false;
    }
    
    return false;
  }
  
  return true;
}

/**
 * Получить список ЖК, для которых доступна программа.
 * @param {Object} program - ипотечная программа
 * @param {Array} complexes - список ЖК для проверки
 * @param {Function} [normalizeBankFn] - функция нормализации названия банка
 * @returns {Array} - массив ЖК, где программа доступна
 */
export function getComplexesForProgram(program, complexes, normalizeBankFn = null) {
  if (!complexes || complexes.length === 0) return [];
  
  return complexes.filter(complex => isProgramAvailableForComplex(program, complex, normalizeBankFn));
}

/**
 * Фильтровать программы, которые доступны хотя бы в одном из указанных ЖК.
 * @param {Array} programsList - список программ
 * @param {Array} complexes - список ЖК
 * @param {Function} [normalizeBankFn] - функция нормализации названия банка
 * @returns {Array} - программы, доступные хотя бы в одном ЖК
 */
export function filterProgramsByComplexes(programsList, complexes, normalizeBankFn = null) {
  if (!complexes || complexes.length === 0) return programsList;
  
  return programsList.filter(program => {
    // Программа проходит, если доступна хотя бы в одном ЖК
    return complexes.some(complex => isProgramAvailableForComplex(program, complex, normalizeBankFn));
  });
}

/**
 * Комплексный фильтр программ по ЖК: регион + банки + застройщик.
 * Делегирует в isProgramAvailableForComplex, чтобы поведение совпадало с
 * проверками в filterProgramsByComplexes/getComplexesForProgram (включая
 * точное сопоставление спец-программ по siteIds).
 * @param {Array} programsList - список программ
 * @param {Object} complex - данные ЖК (regionId, bankIds, developerId, site_id)
 * @param {Function} [normalizeBankFn] - функция нормализации названия банка
 * @returns {Array} - отфильтрованный список программ
 */
export function filterProgramsByComplex(programsList, complex, normalizeBankFn = null) {
  if (!complex) return programsList;
  return programsList.filter((p) => isProgramAvailableForComplex(p, complex, normalizeBankFn));
}
