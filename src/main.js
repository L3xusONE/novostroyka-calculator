import {
  getMortgageResults,
  getProgramLimits,
  filterProgramsByContext,
  filterProgramsByBanks,
  filterProgramsByComplex,
  filterProgramsByComplexes,
  getComplexesForProgram,
  getCombinedMortgageResults,
  formatMoney,
  getProgramType,
} from './calculator.js';
import { defaultMortgagePrograms } from './data/programs.js';
import { regions } from './data/regions.js';
// developers теперь берутся динамически из данных ЖК
import { residentialComplexes } from './data/residentialComplexes.js';
import { normalizeBankName } from './data/banks.js';

let mortgageProgramsList = defaultMortgagePrograms;
let residentialComplexesList = residentialComplexes;
let installmentsList = [];

// Флаги и константы для оптимизации начальной загрузки
let isInitialLoad = true;
const INITIAL_PROGRAMS_LIMIT = 10;
const loadingOverlay = document.getElementById('loading-overlay');
const moreProgramsHint = document.getElementById('more-programs-hint');
const showAllBtn = document.getElementById('show-all-btn');

/**
 * Debounce функция для предотвращения множественных вызовов.
 */
function debounce(fn, delay) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

/**
 * Показать loading overlay.
 */
function showLoadingOverlay() {
  if (loadingOverlay) {
    loadingOverlay.classList.remove('hidden');
  }
}

/**
 * Скрыть loading overlay с анимацией.
 */
function hideLoadingOverlay() {
  if (loadingOverlay) {
    loadingOverlay.classList.add('hidden');
  }
}

// Загрузка программ из JSON
fetch('/mortgage-programs.json')
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then((data) => {
    if (Array.isArray(data) && data.length > 0) mortgageProgramsList = data;
    invalidateFilterCache(); // Инвалидируем кэш при обновлении данных
    updateAll();
    // Скрываем overlay после первого рендера
    hideLoadingOverlay();
  })
  .catch(() => {
    // Даже при ошибке скрываем overlay
    hideLoadingOverlay();
  });

// Загрузка ЖК из JSON (если есть)
fetch('/residential-complexes.json')
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then((data) => {
    if (Array.isArray(data) && data.length > 0) {
      residentialComplexesList = data;
      invalidateFilterCache(); // Инвалидируем кэш при обновлении данных ЖК
      // Обновляем селекты после загрузки данных ЖК
      updateDeveloperSelect(regionSelect.value);
      updateComplexSelect();
      updateAll(); // Перерисовываем с новыми данными
    }
  })
  .catch(() => {});

// Загрузка рассрочек из JSON
fetch('/installments.json')
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then((data) => {
    if (Array.isArray(data) && data.length > 0) {
      installmentsList = data;
      renderInstallments();
    }
  })
  .catch(() => {});

const form = document.getElementById('calc-form');
const resultsSection = document.getElementById('results');
const mortgageTbody = document.getElementById('mortgage-tbody');
const mortgageEmpty = document.getElementById('mortgage-empty');
const combinedCards = document.getElementById('combined-cards');
const combinedEmpty = document.getElementById('combined-empty');
const installmentTbody = document.getElementById('installment-tbody');
const installmentEmpty = document.getElementById('installment-empty');
const mortgageHintsContainer = document.getElementById('mortgage-hints');
const installmentHintsContainer = document.getElementById('installment-hints');

const regionSelect = document.getElementById('region');
const developerSelect = document.getElementById('developer');
const complexSelect = document.getElementById('complex');
const priceSlider = document.getElementById('price-slider');
const priceInput = document.getElementById('price');
const priceValue = document.getElementById('price-value');
const downSlider = document.getElementById('down-payment-slider');
const downInput = document.getElementById('down-payment');
const downValue = document.getElementById('down-payment-value');
const termSlider = document.getElementById('term-slider');
const termInput = document.getElementById('term');
const termValue = document.getElementById('term-value');
const hasChildrenCheckbox = document.getElementById('has-children');
const isItSpecialistCheckbox = document.getElementById('is-it-specialist');

// Сводка расчёта
const calcSummary = document.getElementById('calc-summary');
const summaryRate = document.getElementById('summary-rate');
const summaryPayment = document.getElementById('summary-payment');
const summaryLoan = document.getElementById('summary-loan');

// Модальное окно
const modal = document.getElementById('program-modal');
const modalOverlay = modal.querySelector('.modal-overlay');
const modalClose = modal.querySelector('.modal-close');
const modalProgramName = document.getElementById('modal-program-name');
const modalCalcParams = document.getElementById('modal-calc-params');
const modalProgramDetails = document.getElementById('modal-program-details');

function formatPrice(num) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(num) + ' ₽';
}

/**
 * Очистка текста от спецсимволов и форматирование для отображения.
 */
function cleanText(text) {
  if (!text) return '—';
  return String(text)
    .replace(/\\n/g, '\n')
    .replace(/[ \t]+/g, ' ')  // Убираем множественные пробелы, но не переносы строк
    .replace(/\n/g, '<br>')   // Переносы строк в HTML
    .trim() || '—';
}

/**
 * Очистить название застройщика от "!!!" и лишних символов.
 */
function cleanDeveloperName(name) {
  if (!name) return '';
  return name.replace(/\s*\(!!!\)\s*/g, '').replace(/\s*!!!\s*/g, '').trim();
}

/**
 * Рассчитать аннуитетный платёж.
 */
function calcAnnuityPayment(loanAmount, yearlyRate, termYears) {
  const monthlyRate = yearlyRate / 12;
  const months = termYears * 12;
  if (monthlyRate === 0) return loanAmount / months;
  return loanAmount * (monthlyRate * Math.pow(1 + monthlyRate, months)) / (Math.pow(1 + monthlyRate, months) - 1);
}

/**
 * Состояние текущего попапа для пересчёта.
 */
let currentModalState = null;

/**
 * Пересчитать параметры ипотеки в попапе при изменении факторов.
 */
function recalculateModalParams() {
  if (!currentModalState) return;
  
  const { baseRate, loanAmount, termYears } = currentModalState;
  
  // Собираем активные факторы
  let rateAdjustment = 0;
  const increaseCheckboxes = modal.querySelectorAll('.rate-factor-increase input[type="checkbox"]');
  const decreaseCheckboxes = modal.querySelectorAll('.rate-factor-decrease input[type="checkbox"]');
  
  increaseCheckboxes.forEach(cb => {
    if (cb.checked) {
      rateAdjustment += parseFloat(cb.dataset.rate) || 0;
    }
  });
  
  decreaseCheckboxes.forEach(cb => {
    if (cb.checked) {
      rateAdjustment -= parseFloat(cb.dataset.rate) || 0;
    }
  });
  
  // Рассчитываем новую ставку
  const newRate = Math.max(0.01, baseRate + rateAdjustment / 100);
  const newMonthlyPayment = calcAnnuityPayment(loanAmount, newRate, termYears);
  const newTotalToRepay = newMonthlyPayment * termYears * 12;
  const newOverpayment = newTotalToRepay - loanAmount;
  
  // Обновляем отображение
  const rateEl = document.getElementById('modal-rate-value');
  const paymentEl = document.getElementById('modal-payment-value');
  const overpaymentEl = document.getElementById('modal-overpayment-value');
  const totalEl = document.getElementById('modal-total-value');
  
  if (rateEl) {
    const ratePercent = (newRate * 100).toFixed(2);
    const baseRatePercent = (baseRate * 100).toFixed(2);
    if (rateAdjustment !== 0) {
      const sign = rateAdjustment > 0 ? '+' : '';
      rateEl.innerHTML = `<span class="rate-adjusted">${ratePercent}%</span> <small class="rate-base">(база ${baseRatePercent}% ${sign}${rateAdjustment.toFixed(1)}%)</small>`;
      rateEl.classList.add('has-adjustment');
    } else {
      rateEl.textContent = `${ratePercent}%`;
      rateEl.classList.remove('has-adjustment');
    }
  }
  if (paymentEl) paymentEl.textContent = formatMoney(Math.round(newMonthlyPayment));
  if (overpaymentEl) overpaymentEl.textContent = formatMoney(Math.round(newOverpayment));
  if (totalEl) totalEl.textContent = formatMoney(Math.round(newTotalToRepay));
}

/**
 * Создать HTML для переключателей факторов.
 */
function createFactorTogglesHtml(factors, type) {
  if (!factors || !Array.isArray(factors) || factors.length === 0) return '';
  
  const isIncrease = type === 'increase';
  const className = isIncrease ? 'rate-factor-increase' : 'rate-factor-decrease';
  const sign = isIncrease ? '+' : '-';
  
  let html = `<div class="rate-factors">`;
  factors.forEach((f, idx) => {
    const id = `factor-${type}-${idx}`;
    html += `
      <label class="rate-factor ${className}">
        <input type="checkbox" id="${id}" data-rate="${f.rate}" />
        <span class="factor-text">${f.factor}</span>
        <span class="factor-rate">${sign}${f.rate}%</span>
      </label>
    `;
  });
  html += `</div>`;
  return html;
}

/**
 * Открыть модальное окно с информацией о программе.
 */
function openProgramModal(result) {
  const { program, monthlyPayment, overpayment, totalToRepay } = result;
  const { price, downPayment, term } = getFormValues();
  
  // Используем loanAmount из result если есть (для комбинированной ипотеки), иначе рассчитываем
  const loanAmount = result.loanAmount != null ? result.loanAmount : (price - downPayment);
  
  // Сохраняем состояние для пересчёта
  currentModalState = {
    baseRate: program.rate,
    loanAmount,
    termYears: term
  };
  
  modalProgramName.textContent = program.name;
  
  // Факторы ставки
  const d = program.details || {};
  const increaseFactors = Array.isArray(d.rateIncreaseFactors) ? d.rateIncreaseFactors : [];
  const decreaseFactors = Array.isArray(d.rateDecreaseFactors) ? d.rateDecreaseFactors : [];
  const hasFactors = increaseFactors.length > 0 || decreaseFactors.length > 0;
  
  // Параметры расчёта пользователя
  let calcHtml = `
    <tr><th>Стоимость квартиры</th><td>${formatMoney(price)}</td></tr>
    <tr><th>Первоначальный взнос</th><td>${formatMoney(downPayment)} (${Math.round(downPayment / price * 100)}%)</td></tr>
    <tr><th>Сумма кредита</th><td>${formatMoney(loanAmount)}</td></tr>
    <tr><th>Срок кредита</th><td>${term} лет</td></tr>
    <tr><th>Ставка</th><td id="modal-rate-value">${(program.rate * 100).toFixed(2)}%</td></tr>
  `;
  
  // Добавляем переключатели факторов, если они есть
  if (increaseFactors.length > 0) {
    calcHtml += `
      <tr class="factors-row">
        <th>Факторы, повышающие ставку</th>
        <td>${createFactorTogglesHtml(increaseFactors, 'increase')}</td>
      </tr>
    `;
  }
  
  if (decreaseFactors.length > 0) {
    calcHtml += `
      <tr class="factors-row">
        <th>Факторы, снижающие ставку</th>
        <td>${createFactorTogglesHtml(decreaseFactors, 'decrease')}</td>
      </tr>
    `;
  }
  
  calcHtml += `
    <tr><th>Ежемесячный платёж</th><td id="modal-payment-value">${formatMoney(monthlyPayment)}</td></tr>
    <tr><th>Переплата</th><td id="modal-overpayment-value">${formatMoney(overpayment)}</td></tr>
    <tr><th>ПСК (общая сумма)</th><td id="modal-total-value">${formatMoney(totalToRepay)}</td></tr>
  `;
  
  modalCalcParams.innerHTML = calcHtml;
  
  // Добавляем обработчики для переключателей факторов
  if (hasFactors) {
    const factorCheckboxes = modalCalcParams.querySelectorAll('.rate-factor input[type="checkbox"]');
    factorCheckboxes.forEach(cb => {
      cb.addEventListener('change', recalculateModalParams);
    });
    
    // Автоматически отмечаем чекбоксы для применимых факторов
    const applicableFactors = getApplicableRateFactors(increaseFactors, price, downPayment, term);
    const applicableTexts = applicableFactors.map(f => f.factor);
    
    const increaseCheckboxes = modalCalcParams.querySelectorAll('.rate-factor-increase input[type="checkbox"]');
    increaseCheckboxes.forEach(cb => {
      const label = cb.closest('.rate-factor');
      const factorText = label.querySelector('.factor-text')?.textContent;
      if (applicableTexts.includes(factorText)) {
        cb.checked = true;
      }
    });
    
    // Пересчитываем параметры с учётом автоматически включённых факторов
    if (applicableFactors.length > 0) {
      recalculateModalParams();
    }
  }
  
  // Детали программы
  let detailsHtml = '';
  
  if (program.isSpecial) {
    // Специальная ипотека - показываем название и описание
    detailsHtml += `<tr><th>Тип</th><td>Специальная программа от застройщика</td></tr>`;
    if (program.bankName) {
      detailsHtml += `<tr><th>Банк</th><td>${cleanDeveloperName(program.bankName)}</td></tr>`;
    }
    if (program.developer) {
      detailsHtml += `<tr><th>Застройщик</th><td>${cleanDeveloperName(program.developer)}</td></tr>`;
    }
    if (program.rate != null) {
      detailsHtml += `<tr><th>Минимальная ставка</th><td>${(program.rate * 100).toFixed(2)}%</td></tr>`;
    }
    if (program.details?.description) {
      detailsHtml += `<tr><th>Описание</th><td>${cleanText(program.details.description)}</td></tr>`;
    }
    if (program.details?.mortgageType) {
      detailsHtml += `<tr><th>Тип ипотеки</th><td>${cleanText(program.details.mortgageType)}</td></tr>`;
    }
    if (program.details?.endDate) {
      detailsHtml += `<tr><th>Действует до</th><td>${cleanText(program.details.endDate)}</td></tr>`;
    }
  } else {
    // Рыночная ипотека - показываем все поля (кроме факторов - они теперь в расчётах)
    if (program.bankName) {
      detailsHtml += `<tr><th>Банк</th><td>${cleanDeveloperName(program.bankName)}</td></tr>`;
    }
    if (program.rate != null) {
      detailsHtml += `<tr><th>Минимальная ставка</th><td>${(program.rate * 100).toFixed(2)}%</td></tr>`;
    }
    if (d.mortgageType) detailsHtml += `<tr><th>Тип ипотеки</th><td>${cleanText(d.mortgageType)}</td></tr>`;
    if (d.propertyType) detailsHtml += `<tr><th>Тип недвижимости</th><td>${cleanText(d.propertyType)}</td></tr>`;
    if (d.paymentType) detailsHtml += `<tr><th>Тип платежа</th><td>${cleanText(d.paymentType)}</td></tr>`;
    if (d.security) detailsHtml += `<tr><th>Обеспечение</th><td>${cleanText(d.security)}</td></tr>`;
    if (d.rateDescription) detailsHtml += `<tr><th>Описание ставок</th><td>${cleanText(d.rateDescription)}</td></tr>`;
    if (d.incomeConfirmation) detailsHtml += `<tr><th>Подтверждение дохода</th><td>${cleanText(d.incomeConfirmation)}</td></tr>`;
    if (d.specialRate) detailsHtml += `<tr><th>Специальная ставка</th><td>${cleanText(d.specialRate)}%</td></tr>`;
    if (d.specialConditions) detailsHtml += `<tr><th>Специальные условия</th><td>${cleanText(d.specialConditions)}</td></tr>`;
    if (d.decisionValidityMonths) detailsHtml += `<tr><th>Срок действия решения</th><td>${cleanText(d.decisionValidityMonths)} мес.</td></tr>`;
    if (d.specialRateValidityMonths) detailsHtml += `<tr><th>Срок действия спец. ставки</th><td>${cleanText(d.specialRateValidityMonths)} мес.</td></tr>`;
    if (d.propertyRequirements) detailsHtml += `<tr><th>Требования к недвижимости</th><td>${cleanText(d.propertyRequirements)}</td></tr>`;
  }
  
  modalProgramDetails.innerHTML = detailsHtml || '<tr><td colspan="2">Дополнительная информация недоступна</td></tr>';
  
  // Секция доступных ЖК (если не выбран конкретный ЖК)
  let complexesSectionEl = document.getElementById('modal-complexes-section');
  if (!complexesSectionEl) {
    // Создаём секцию, если её нет
    complexesSectionEl = document.createElement('div');
    complexesSectionEl.id = 'modal-complexes-section';
    complexesSectionEl.className = 'modal-section';
    modalProgramDetails.parentElement.parentElement.appendChild(complexesSectionEl);
  }
  
  // Ленивая загрузка availableComplexes: вычисляем только при открытии попапа
  if (result.showComplexesList && result.availableComplexes === null && result._filteredComplexes) {
    result.availableComplexes = getComplexesForProgram(
      result.program, 
      result._filteredComplexes, 
      normalizeBankName
    );
  }
  
  if (result.showComplexesList && result.availableComplexes && result.availableComplexes.length > 0) {
    // Группируем ЖК по застройщикам
    const byDeveloper = {};
    result.availableComplexes.forEach(c => {
      const devName = c.developer ? cleanDeveloperName(c.developer) : 'Другие';
      if (!byDeveloper[devName]) byDeveloper[devName] = [];
      byDeveloper[devName].push(c);
    });
    
    let complexesHtml = '<h3>Доступные ЖК</h3><div class="modal-complexes-list">';
    
    Object.keys(byDeveloper).sort().forEach(devName => {
      const complexes = byDeveloper[devName];
      complexesHtml += `<div class="modal-developer-group">`;
      complexesHtml += `<div class="modal-developer-name">${devName}</div>`;
      complexesHtml += `<ul class="modal-complexes-names">`;
      complexes.forEach(c => {
        complexesHtml += `<li>${c.site_name}</li>`;
      });
      complexesHtml += '</ul></div>';
    });
    
    complexesHtml += '</div>';
    complexesSectionEl.innerHTML = complexesHtml;
    complexesSectionEl.hidden = false;
  } else {
    complexesSectionEl.innerHTML = '';
    complexesSectionEl.hidden = true;
  }
  
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

/**
 * Закрыть модальное окно.
 */
function closeProgramModal() {
  modal.hidden = true;
  document.body.style.overflow = '';
}

// События для закрытия модального окна
modalClose.addEventListener('click', closeProgramModal);
modalOverlay.addEventListener('click', closeProgramModal);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.hidden) {
    closeProgramModal();
  }
});

function getFormValues() {
  const price = Number(priceInput.value) || Number(priceSlider.value) || 0;
  const downPayment = Number(downInput.value) || Number(downSlider.value) || 0;
  const term = Number(termInput.value) || Number(termSlider.value) || 20;
  const hasChildren = hasChildrenCheckbox.checked;
  const isItSpecialist = isItSpecialistCheckbox.checked;
  const regionId = regionSelect.value;
  
  // Получаем ID застройщика и его нормализованный developerId из выбранной опции
  const developerIdRaw = developerSelect.value; // developer_id из CSV
  const selectedDevOption = developerSelect.options[developerSelect.selectedIndex];
  const developerId = selectedDevOption?.dataset?.developerId || ''; // нормализованный ID (pik, lsr, etc.)
  const developerName = selectedDevOption?.textContent || '';
  
  const complexId = complexSelect.value;
  const complex = complexId ? residentialComplexesList.find((c) => c.site_id === Number(complexId)) || null : null;
  return { price, downPayment, term, hasChildren, isItSpecialist, regionId, developerId, developerName, developerIdRaw, complexId, complex };
}

/**
 * Получить отфильтрованный список ЖК по региону и застройщику.
 * @returns {Array} - список ЖК, соответствующих фильтрам
 */
// Кэш для отфильтрованных данных (избегаем повторных O(P×C) операций)
let filterCache = {
  key: null,
  complexes: null,
  programs: null
};

/**
 * Инвалидация кэша фильтрации.
 * Вызывается при изменении селекторов региона/застройщика/ЖК.
 */
function invalidateFilterCache() {
  filterCache.key = null;
}

function getFilteredComplexes() {
  const { regionId, developerIdRaw, complexId } = getFormValues();
  const cacheKey = `${regionId}-${developerIdRaw}-${complexId}`;
  
  // Проверяем кэш
  if (filterCache.key === cacheKey && filterCache.complexes !== null) {
    return filterCache.complexes;
  }
  
  const filtered = residentialComplexesList.filter(c => {
    // Фильтр по региону
    if (regionId && !matchesRegion(c.regionId, regionId)) {
      return false;
    }
    // Фильтр по застройщику
    if (developerIdRaw && String(c.developer_id) !== developerIdRaw) {
      return false;
    }
    return true;
  });
  
  // Сохраняем в кэш (programs обновится в getBaseFilteredPrograms)
  filterCache.key = cacheKey;
  filterCache.complexes = filtered;
  
  return filtered;
}

/**
 * Базовая фильтрация программ по ЖК/застройщику (без фильтра по типу программы).
 * Используется для комбинированной ипотеки.
 */
function getBaseFilteredPrograms() {
  const { regionId, developerIdRaw, complexId, complex } = getFormValues();
  const cacheKey = `${regionId}-${developerIdRaw}-${complexId}`;
  
  // Проверяем кэш
  if (filterCache.key === cacheKey && filterCache.programs !== null) {
    return filterCache.programs;
  }
  
  let filtered = mortgageProgramsList;
  
  // Если выбран конкретный ЖК, фильтруем по нему
  if (complex) {
    filtered = filterProgramsByComplex(filtered, complex, normalizeBankName);
  } else {
    // Иначе получаем все ЖК по выбранным фильтрам и фильтруем программы по ним
    const filteredComplexes = getFilteredComplexes();
    
    if (filteredComplexes.length > 0) {
      // Фильтруем программы, которые доступны хотя бы в одном из ЖК
      filtered = filterProgramsByComplexes(filtered, filteredComplexes, normalizeBankName);
    }
    // Если нет ЖК по фильтрам или фильтры пустые — показываем все программы
  }
  
  // Сохраняем в кэш
  filterCache.key = cacheKey;
  filterCache.programs = filtered;
  
  return filtered;
}

/**
 * Фильтрация программ с учётом выбранного типа (семейная/IT).
 * Используется для основной вкладки "Ипотека".
 */
function getFilteredPrograms() {
  const { complex, hasChildren, isItSpecialist, regionId } = getFormValues();
  let filtered = getBaseFilteredPrograms();
  const effectiveRegionId = complex?.regionId || regionId;
  
  // Фильтр по семейной ипотеке: показываем ТОЛЬКО семейные программы
  if (hasChildren) {
    filtered = filtered.filter((p) => getProgramType(p) === 'family');
  }
  
  // Фильтр по IT-ипотеке: показываем ТОЛЬКО IT-программы
  if (isItSpecialist) {
    const itExcludedRegions = ['moscow', 'mo', 'spb', 'lo', 'moscow-mo', 'spb-lo'];
    
    // Если регион исключён — возвращаем пустой список IT-программ
    if (itExcludedRegions.includes(effectiveRegionId)) {
      return [];
    }
    
    filtered = filtered.filter((p) => getProgramType(p) === 'it');
  }
  
  return filtered;
}

/**
 * Список регионов, где IT-ипотека недоступна
 */
const IT_EXCLUDED_REGIONS = ['moscow', 'mo', 'spb', 'lo', 'moscow-mo', 'spb-lo'];

/**
 * Проверка, исключён ли регион для IT-ипотеки
 */
function isItExcludedRegion(regionId) {
  return IT_EXCLUDED_REGIONS.includes(regionId);
}

/**
 * Получить подсказки для улучшения выдачи ипотечных программ.
 * Возвращает массив объектов { type, text, priority }
 */
function getMortgageHints(currentResultsCount, basePrograms = null, currentFiltered = null) {
  const hints = [];
  const { price, downPayment, term, hasChildren, isItSpecialist, regionId, complex } = getFormValues();
  const effectiveRegionId = complex?.regionId || regionId;
  const userDownPercent = price > 0 ? Math.round((downPayment / price) * 100) : 0;
  const loanAmount = price - downPayment;
  
  // Используем переданные данные или получаем из кэша (избегаем повторных вызовов)
  if (!basePrograms) {
    basePrograms = getBaseFilteredPrograms();
  }
  
  // 1. Подсказка про недоступность IT в регионе (критичная)
  if (isItSpecialist && isItExcludedRegion(effectiveRegionId)) {
    hints.push({
      type: 'it-region',
      text: 'IT ипотека недоступна в Москве, Московской области, Санкт-Петербурге и Ленинградской области',
      priority: 1
    });
  }
  
  // 2. Подсказка по семейной ипотеке
  if (!hasChildren) {
    // Считаем сколько семейных программ доступно при текущих параметрах
    const familyPrograms = basePrograms.filter(p => getProgramType(p) === 'family');
    // Проверяем, сколько из них прошли бы фильтр matchMortgage
    let availableFamilyCount = 0;
    for (const p of familyPrograms) {
      const minDown = p.minDownPaymentPercent ?? 0;
      if (userDownPercent >= minDown) {
        availableFamilyCount++;
      }
    }
    
    if (availableFamilyCount > 0) {
      hints.push({
        type: 'family',
        text: `Включите "Семейная ипотека" для доступа к ${availableFamilyCount} льготным программам`,
        priority: 3
      });
    }
  }
  
  // 3. Подсказка по IT-ипотеке
  if (!isItSpecialist && !isItExcludedRegion(effectiveRegionId)) {
    const itPrograms = basePrograms.filter(p => getProgramType(p) === 'it');
    let availableItCount = 0;
    for (const p of itPrograms) {
      const minDown = p.minDownPaymentPercent ?? 0;
      if (userDownPercent >= minDown) {
        availableItCount++;
      }
    }
    
    if (availableItCount > 0) {
      hints.push({
        type: 'it',
        text: `Включите "IT ипотека" для доступа к ${availableItCount} программам`,
        priority: 3
      });
    }
  }
  
  // 4. Подсказка по увеличению ПВ
  // Находим программы, которые станут доступны при увеличении ПВ
  if (!currentFiltered) {
    currentFiltered = getFilteredPrograms();
  }
  const programsNeedingHigherDown = [];
  
  for (const p of currentFiltered) {
    const minDown = p.minDownPaymentPercent ?? 0;
    if (minDown > userDownPercent) {
      programsNeedingHigherDown.push({ program: p, requiredPercent: minDown });
    }
  }
  
  if (programsNeedingHigherDown.length > 0) {
    // Группируем по минимальному требуемому ПВ
    const byPercent = {};
    for (const item of programsNeedingHigherDown) {
      const pct = item.requiredPercent;
      if (!byPercent[pct]) byPercent[pct] = [];
      byPercent[pct].push(item.program);
    }
    
    // Находим минимальный процент для дополнительных программ
    const percentages = Object.keys(byPercent).map(Number).sort((a, b) => a - b);
    if (percentages.length > 0) {
      const minRequired = percentages[0];
      const count = byPercent[minRequired].length;
      hints.push({
        type: 'down-payment',
        text: `Увеличьте первоначальный взнос до ${minRequired}% для доступа к ${count} программам`,
        priority: 2
      });
    }
  }
  
  // Сортируем по приоритету и возвращаем максимум 3 подсказки
  return hints.sort((a, b) => a.priority - b.priority).slice(0, 3);
}

/**
 * Получить подсказки для улучшения выдачи рассрочек.
 */
function getInstallmentHints() {
  const hints = [];
  const { price, downPayment, complex, regionId, developerIdRaw } = getFormValues();
  const userDownPercent = price > 0 ? Math.round((downPayment / price) * 100) : 0;
  
  // Получаем все рассрочки, отфильтрованные по ЖК/региону/застройщику, но БЕЗ фильтра по ПВ
  let baseInstallments;
  
  if (complex) {
    baseInstallments = installmentsList.filter(inst => {
      if (inst.siteId && inst.siteId === complex.site_id) return true;
      if (inst.siteName && complex.site_name && 
          inst.siteName.toLowerCase() === complex.site_name.toLowerCase()) return true;
      return false;
    });
  } else {
    baseInstallments = installmentsList.filter(inst => {
      const linkedComplex = getComplexForInstallment(inst);
      if (!linkedComplex && (regionId || developerIdRaw)) return false;
      if (regionId && linkedComplex && !matchesRegion(linkedComplex.regionId, regionId)) return false;
      if (developerIdRaw && linkedComplex && String(linkedComplex.developer_id) !== developerIdRaw) return false;
      return true;
    });
  }
  
  // Фильтруем только активные
  baseInstallments = baseInstallments.filter(isInstallmentActive);
  
  // Находим рассрочки, которые требуют больший ПВ
  const installmentsNeedingHigherDown = baseInstallments.filter(inst => {
    if (inst.initialPaymentPercent == null) return false;
    return inst.initialPaymentPercent > userDownPercent;
  });
  
  if (installmentsNeedingHigherDown.length > 0) {
    // Группируем по минимальному требуемому ПВ
    const byPercent = {};
    for (const inst of installmentsNeedingHigherDown) {
      const pct = inst.initialPaymentPercent;
      if (!byPercent[pct]) byPercent[pct] = [];
      byPercent[pct].push(inst);
    }
    
    // Находим минимальный процент для дополнительных рассрочек
    const percentages = Object.keys(byPercent).map(Number).sort((a, b) => a - b);
    if (percentages.length > 0) {
      const minRequired = percentages[0];
      const count = byPercent[minRequired].length;
      hints.push({
        type: 'down-payment',
        text: `Увеличьте первоначальный взнос до ${minRequired}% для доступа к ${count} рассрочкам`,
        priority: 2
      });
    }
  }
  
  return hints.slice(0, 2);
}

/**
 * Определить, какие факторы применимы к текущим параметрам калькулятора.
 * Возвращает массив { factor, rate, reason } для факторов, которые сработали.
 */
function getApplicableRateFactors(rateFactors, price, downPayment, term) {
  if (!rateFactors || !Array.isArray(rateFactors)) return [];
  
  const userDownPercent = price > 0 ? (downPayment / price) * 100 : 0;
  const applicable = [];
  
  for (const f of rateFactors) {
    // Паттерн: "Первоначальный взнос от X% до Y%" (без \w, т.к. не работает с кириллицей)
    const downPaymentMatch = f.factor.match(/первоначальный взнос от ([\d.,]+)%?\s*до\s*([\d.,]+)%?/i);
    if (downPaymentMatch) {
      const minPercent = parseFloat(downPaymentMatch[1].replace(',', '.'));
      const maxPercent = parseFloat(downPaymentMatch[2].replace(',', '.'));
      if (userDownPercent >= minPercent && userDownPercent < maxPercent) {
        applicable.push({
          ...f,
          reason: `ПВ ${userDownPercent.toFixed(1)}% в диапазоне ${minPercent}-${maxPercent}%`
        });
      }
    }
  }
  
  return applicable;
}

function initSelects() {
  // Добавляем опцию "Любой регион" в начало
  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent = 'Любой регион';
  regionSelect.appendChild(emptyOpt);
  
  regions.forEach((r) => {
    const opt = document.createElement('option');
    opt.value = r.id;
    opt.textContent = r.name;
    regionSelect.appendChild(opt);
  });
  regionSelect.value = ''; // По умолчанию - любой регион
  updateDeveloperSelect(regionSelect.value);
}

/**
 * Обновляет селект застройщиков на основе данных ЖК.
 * Если выбран регион - показывает только застройщиков из этого региона.
 */
function updateDeveloperSelect(regionId) {
  const currentValue = developerSelect.value;
  developerSelect.innerHTML = '';
  
  // Добавляем опцию "Любой застройщик"
  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent = 'Любой застройщик';
  developerSelect.appendChild(emptyOpt);
  
  // Извлекаем уникальных застройщиков из ЖК
  const developerMap = new Map(); // developer_id -> { name, developerId, count }
  
  residentialComplexesList.forEach((c) => {
    // Фильтруем по региону, если выбран
    if (!matchesRegion(c.regionId, regionId)) return;
    
    if (c.developer_id && c.developer) {
      const key = c.developer_id;
      if (!developerMap.has(key)) {
        developerMap.set(key, {
          id: String(c.developer_id),
          name: c.developer,
          developerId: c.developerId, // нормализованный ID
          count: 1,
        });
      } else {
        developerMap.get(key).count++;
      }
    }
  });
  
  // Сортируем по количеству ЖК (популярные сверху)
  const sortedDevelopers = [...developerMap.values()].sort((a, b) => b.count - a.count);
  
  sortedDevelopers.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.dataset.developerId = d.developerId; // сохраняем нормализованный ID
    // Убираем "!!!" из названия застройщика
    opt.textContent = cleanDeveloperName(d.name);
    developerSelect.appendChild(opt);
  });
  
  // Сохраняем выбор, если застройщик есть в списке
  if (sortedDevelopers.some((d) => d.id === currentValue)) {
    developerSelect.value = currentValue;
  } else {
    developerSelect.value = '';
  }
}

/**
 * Проверка соответствия региона с учётом объединённых регионов.
 * 'moscow-mo' включает 'moscow' и 'mo'
 * 'spb-lo' включает 'spb' и 'lo'
 */
function matchesRegion(complexRegionId, selectedRegionId) {
  if (!selectedRegionId) return true;
  if (complexRegionId === selectedRegionId) return true;
  
  // Москва и МО (объединённый регион)
  const moscowGroup = ['moscow', 'mo'];
  if (selectedRegionId === 'moscow-mo' && moscowGroup.includes(complexRegionId)) {
    return true;
  }
  
  // Санкт-Петербург и ЛО (объединённый регион)
  const spbGroup = ['spb', 'lo'];
  if (selectedRegionId === 'spb-lo' && spbGroup.includes(complexRegionId)) {
    return true;
  }
  
  return false;
}

/**
 * Обновить список ЖК в зависимости от региона и застройщика.
 * Использует residentialComplexesList (может быть загружен из JSON).
 */
function updateComplexSelect() {
  const regionId = regionSelect.value;
  const developerIdRaw = developerSelect.value; // developer_id из CSV (число)
  const currentValue = complexSelect.value;
  
  // Фильтруем ЖК по региону и застройщику из загруженного списка
  let list = residentialComplexesList;
  if (regionId || developerIdRaw) {
    list = residentialComplexesList.filter((c) => {
      if (regionId && !matchesRegion(c.regionId, regionId)) return false;
      // Сравниваем developer_id (число) с выбранным значением (строка)
      if (developerIdRaw && String(c.developer_id) !== developerIdRaw) return false;
      return true;
    });
  }
  
  complexSelect.innerHTML = '<option value="">Любой ЖК</option>';
  list.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.site_id;
    opt.textContent = c.site_name;
    complexSelect.appendChild(opt);
  });
  
  // Сохранить выбор если ЖК всё ещё в списке
  if (list.some((c) => String(c.site_id) === currentValue)) {
    complexSelect.value = currentValue;
  } else {
    complexSelect.value = '';
  }
}

/**
 * Преобразовать regionId ЖК в ID для селекта региона.
 * 'moscow' или 'mo' -> 'moscow-mo'
 * 'spb' или 'lo' -> 'spb-lo'
 */
function getRegionSelectId(complexRegionId) {
  if (complexRegionId === 'moscow' || complexRegionId === 'mo') {
    return 'moscow-mo';
  }
  if (complexRegionId === 'spb' || complexRegionId === 'lo') {
    return 'spb-lo';
  }
  return complexRegionId;
}

/**
 * При выборе ЖК — автоматически установить регион и застройщика.
 */
function onComplexChange() {
  const complexId = complexSelect.value;
  if (!complexId) {
    updateAll();
    return;
  }
  
  const complex = residentialComplexesList.find((c) => c.site_id === Number(complexId));
  if (complex) {
    // Установить регион (преобразуем regionId ЖК в ID для селекта)
    const regionSelectId = getRegionSelectId(complex.regionId);
    if (regionSelectId && regionSelect.value !== regionSelectId) {
      regionSelect.value = regionSelectId;
      updateDeveloperSelect(regionSelectId);
    }
    
    // Установить застройщика по developer_id из CSV
    const devIdStr = String(complex.developer_id);
    if (complex.developer_id && developerSelect.value !== devIdStr) {
      // Проверить, есть ли застройщик в списке
      const devOpt = Array.from(developerSelect.options).find(o => o.value === devIdStr);
      if (devOpt) {
        developerSelect.value = devIdStr;
      }
    }
  }
  
  updateAll();
}

regionSelect.addEventListener('change', () => {
  showLoadingOverlay();
  // Используем setTimeout чтобы overlay успел отрисоваться до тяжёлых вычислений
  setTimeout(() => {
    invalidateFilterCache();
    updateDeveloperSelect(regionSelect.value);
    updateComplexSelect();
    updateAll();
    hideLoadingOverlay();
  }, 10);
});

developerSelect.addEventListener('change', () => {
  showLoadingOverlay();
  setTimeout(() => {
    invalidateFilterCache();
    updateComplexSelect();
    updateAll();
    hideLoadingOverlay();
  }, 10);
});

complexSelect.addEventListener('change', () => {
  invalidateFilterCache();
  onComplexChange();
});

function updateSliderProgress(slider) {
  const min = Number(slider.min) || 0;
  const max = Number(slider.max) || 100;
  const val = Number(slider.value);
  const percentage = ((val - min) / (max - min)) * 100;
  slider.style.setProperty('--value', percentage + '%');
}

function updatePriceDisplay() {
  const v = Number(priceSlider.value);
  priceInput.value = v;
  priceValue.textContent = formatPrice(v);
  updateSliderProgress(priceSlider);
}

function updateDownDisplay() {
  const absoluteValue = Number(downSlider.value);
  const price = Number(priceInput.value) || Number(priceSlider.value) || 0;
  const pct = price > 0 ? Math.round((absoluteValue / price) * 100) : 0;
  downInput.value = absoluteValue;
  downValue.textContent = `${formatMoney(absoluteValue)} (${pct}%)`;
  updateSliderProgress(downSlider);
}

function updateTermDisplay() {
  const years = Number(termSlider.value);
  termInput.value = years;
  termValue.textContent = years + (years === 1 ? ' год' : years < 5 ? ' года' : ' лет');
  updateSliderProgress(termSlider);
}

// Debounced версия updateAll для слайдеров (предотвращает фризы при быстром движении)
const debouncedUpdateAll = debounce(updateAll, 150);

priceSlider.addEventListener('input', () => {
  updatePriceDisplay();
  // Обновляем слайдер ПВ при изменении цены (пропорционально)
  const oldPrice = Number(downSlider.max) || 1;
  const newPrice = Number(priceSlider.value);
  const oldDown = Number(downSlider.value);
  const ratio = oldDown / oldPrice;
  downSlider.max = newPrice;
  downSlider.value = Math.round(newPrice * ratio);
  updateDownDisplay();
  debouncedUpdateAll();
});
downSlider.addEventListener('input', () => {
  updateDownDisplay();
  debouncedUpdateAll();
});
termSlider.addEventListener('input', () => {
  updateTermDisplay();
  debouncedUpdateAll();
});
hasChildrenCheckbox.addEventListener('change', updateAll);
isItSpecialistCheckbox.addEventListener('change', updateAll);

function updateSliderBounds() {
  const { term, hasChildren, isItSpecialist, regionId, complex } = getFormValues();
  const price = Number(priceInput.value) || Number(priceSlider.value) || 0;
  
  // Обновляем максимум слайдера первоначального взноса
  downSlider.max = price;
  downSlider.step = Math.max(10000, Math.round(price / 100)); // Шаг ~1% от цены
  
  // Минимальный первоначальный взнос для льготных программ (семейная, IT)
  let minDownPercent = 0;
  if (hasChildren || isItSpecialist) {
    minDownPercent = 20.1; // Минимум 20.1% для льготных программ
  }
  
  const minDownAbsolute = Math.ceil(price * minDownPercent / 100);
  downSlider.min = minDownAbsolute;
  
  // Если текущее значение меньше минимума, корректируем
  if (Number(downSlider.value) < minDownAbsolute) {
    downSlider.value = minDownAbsolute;
  }
  
  // Если значение больше цены, корректируем
  if (Number(downSlider.value) > price) {
    downSlider.value = Math.round(price * 0.3); // По умолчанию 30%
  }
  
  // Всегда обновляем отображение после изменения min/max
  updateDownDisplay();
  
  // Максимальная стоимость квартиры — 200 млн ₽
  priceSlider.max = 200000000;
}

/**
 * Рендер карточки комбинированной ипотеки.
 */
function renderCombinedCard(result) {
  const card = document.createElement('div');
  card.className = 'combined-card';
  
  const { subsidizedPart, marketPart, combined, comparison } = result;
  
  // Получаем названия банков (очищаем от "!!!")
  const subsidizedBank = cleanDeveloperName(subsidizedPart.program.bankName || subsidizedPart.program.source || '');
  const marketBank = cleanDeveloperName(marketPart.program.bankName || marketPart.program.source || '');
  
  card.innerHTML = `
    <div class="combined-card-header">
      <h3>${subsidizedPart.program.name} + ${marketPart.program.name}</h3>
      <div class="combined-card-subtitle">${subsidizedBank}${marketBank && subsidizedBank !== marketBank ? ' / ' + marketBank : ''}</div>
    </div>
    <div class="combined-card-body">
      <div class="combined-parts">
        <div class="combined-part combined-part-subsidized">
          <span class="combined-part-label">Льготная часть</span>
          <div class="combined-part-program">
            <strong>${subsidizedPart.program.name}</strong>
            ${subsidizedBank ? `<span class="combined-part-bank">${subsidizedBank}</span>` : ''}
          </div>
          <div class="combined-part-row">
            <span>Сумма кредита</span>
            <span class="combined-part-value">${formatMoney(subsidizedPart.loanAmount)}</span>
          </div>
          <div class="combined-part-row">
            <span>Ставка</span>
            <span class="combined-part-value">${(subsidizedPart.program.rate * 100).toFixed(1)}%</span>
          </div>
          <div class="combined-part-row">
            <span>Платёж/мес</span>
            <span class="combined-part-value">${formatMoney(subsidizedPart.monthlyPayment)}</span>
          </div>
          <div class="combined-part-row">
            <span>Переплата</span>
            <span class="combined-part-value">${formatMoney(subsidizedPart.overpayment)}</span>
          </div>
        </div>
        <div class="combined-part combined-part-market">
          <span class="combined-part-label">Рыночная часть</span>
          <div class="combined-part-program">
            <strong>${marketPart.program.name}</strong>
            ${marketBank ? `<span class="combined-part-bank">${marketBank}</span>` : ''}
          </div>
          <div class="combined-part-row">
            <span>Сумма кредита</span>
            <span class="combined-part-value">${formatMoney(marketPart.loanAmount)}</span>
          </div>
          <div class="combined-part-row">
            <span>Ставка</span>
            <span class="combined-part-value">${(marketPart.program.rate * 100).toFixed(1)}%</span>
          </div>
          <div class="combined-part-row">
            <span>Платёж/мес</span>
            <span class="combined-part-value">${formatMoney(marketPart.monthlyPayment)}</span>
          </div>
          <div class="combined-part-row">
            <span>Переплата</span>
            <span class="combined-part-value">${formatMoney(marketPart.overpayment)}</span>
          </div>
        </div>
      </div>
      <div class="combined-total">
        <div class="combined-total-row">
          <span class="combined-total-label">Общий платёж в месяц</span>
          <span class="combined-total-value best">${formatMoney(combined.monthlyPayment)}</span>
        </div>
        <div class="combined-total-row">
          <span class="combined-total-label">Общая переплата</span>
          <span class="combined-total-value">${formatMoney(combined.overpayment)}</span>
        </div>
        <div class="combined-total-row">
          <span class="combined-total-label">Средневзвешенная ставка</span>
          <span class="combined-total-value">${(combined.weightedRate * 100).toFixed(2)}%</span>
        </div>
      </div>
      ${comparison.savings > 0 ? `
        <div class="combined-savings">
          <strong>Экономия:</strong> ${formatMoney(comparison.savings)} по сравнению с полностью рыночной ипотекой
        </div>
      ` : ''}
    </div>
  `;
  
  // Делаем части кликабельными для открытия попапа программы
  const subsidizedPartEl = card.querySelector('.combined-part-subsidized');
  const marketPartEl = card.querySelector('.combined-part-market');
  
  if (subsidizedPartEl) {
    subsidizedPartEl.style.cursor = 'pointer';
    subsidizedPartEl.title = 'Нажмите для просмотра деталей программы';
    subsidizedPartEl.addEventListener('click', (e) => {
      e.stopPropagation();
      openProgramModal(subsidizedPart);
    });
  }
  
  if (marketPartEl) {
    marketPartEl.style.cursor = 'pointer';
    marketPartEl.title = 'Нажмите для просмотра деталей программы';
    marketPartEl.addEventListener('click', (e) => {
      e.stopPropagation();
      openProgramModal(marketPart);
    });
  }
  
  return card;
}

/**
 * Отрисовка подсказок в контейнере.
 */
function renderHints(hints, container) {
  if (!container) return;
  
  if (!hints || hints.length === 0) {
    container.innerHTML = '';
    return;
  }
  
  container.innerHTML = hints.map(h => {
    const iconClass = h.type === 'it-region' ? 'hint-warning' : 'hint-info';
    const icon = h.type === 'it-region' ? '⚠️' : '💡';
    return `<div class="hint ${iconClass}">
      <span class="hint-icon">${icon}</span>
      <span class="hint-text">${h.text}</span>
    </div>`;
  }).join('');
}

function renderResults() {
  const { price, downPayment, term, hasChildren, regionId, complex } = getFormValues();
  const filtered = getFilteredPrograms(); // Строгая фильтрация по типу программы
  const baseFiltered = getBaseFilteredPrograms(); // Базовая фильтрация для комбинированной ипотеки

  // Вычисляем сумму кредита для сводки
  const loanAmount = price - downPayment;
  
  if (price <= 0 || downPayment >= price) {
    resultsSection.hidden = true;
    calcSummary.hidden = true;
    return;
  }

  resultsSection.hidden = false;
  calcSummary.hidden = false;
  
  // Обновляем сводку расчёта
  summaryLoan.textContent = formatMoney(loanAmount);

  // Используем регион из ЖК если выбран
  const effectiveRegionId = complex?.regionId || regionId;
  
  // Получаем отфильтрованный список ЖК для отображения доступных ЖК в программах
  const filteredComplexes = complex ? [complex] : getFilteredComplexes();
  // Флаг: нужно ли показывать список ЖК (только если не выбран конкретный ЖК)
  const showComplexesList = !complex;

  // Для обычной ипотеки используем строгую фильтрацию
  const mortgageResults = getMortgageResults(price, downPayment, term, hasChildren, filtered, effectiveRegionId);
  // Для комбинированной ипотеки используем базовую фильтрацию (льготная + рыночная)
  const combinedResults = getCombinedMortgageResults(price, downPayment, term, hasChildren, baseFiltered, effectiveRegionId);

  // Рендер обычных ипотечных программ (с дедупликацией)
  mortgageTbody.innerHTML = '';
  
  // Добавляем флаг для ленивой загрузки availableComplexes (вычисляется в попапе)
  mortgageResults.forEach(r => {
    r.availableComplexes = null; // Ленивая загрузка - вычисляем только при открытии попапа
    r.showComplexesList = showComplexesList;
    r._filteredComplexes = filteredComplexes; // Сохраняем для ленивой загрузки
  });
  
  // Дедупликация: оставляем уникальные программы по имени + банку + ставке
  const seenPrograms = new Map();
  const uniqueResults = [];
  
  mortgageResults.forEach((r) => {
    const key = `${r.program.name}|${r.program.bankName || r.program.source}|${r.program.rate}`;
    if (!seenPrograms.has(key)) {
      seenPrograms.set(key, r);
      uniqueResults.push(r);
    }
    // Примечание: объединение списков ЖК убрано для оптимизации (ленивая загрузка)
  });
  
  if (uniqueResults.length === 0) {
    mortgageEmpty.hidden = false;
    summaryRate.textContent = '—';
    summaryPayment.textContent = '—';
    if (moreProgramsHint) moreProgramsHint.hidden = true;
  } else {
    mortgageEmpty.hidden = true;
    
    // Предварительно вычисляем показатели с учётом сработавших факторов для каждой программы
    const loanAmount = price - downPayment;
    uniqueResults.forEach(r => {
      const rateFactors = r.program.details?.rateIncreaseFactors || [];
      const applicableFactors = getApplicableRateFactors(rateFactors, price, downPayment, term);
      const rateAdjustment = applicableFactors.reduce((sum, f) => sum + f.rate, 0);
      
      if (rateAdjustment > 0) {
        const effectiveRate = r.program.rate + rateAdjustment / 100;
        r._displayRate = effectiveRate;
        r._displayMonthlyPayment = calcAnnuityPayment(loanAmount, effectiveRate, term);
        r._displayTotalToRepay = r._displayMonthlyPayment * term * 12;
        r._displayOverpayment = r._displayTotalToRepay - loanAmount;
        r._rateAdjustment = rateAdjustment;
        r._applicableFactors = applicableFactors;
      } else {
        r._displayRate = r.program.rate;
        r._displayMonthlyPayment = r.monthlyPayment;
        r._displayTotalToRepay = r.totalToRepay;
        r._displayOverpayment = r.overpayment;
        r._rateAdjustment = 0;
        r._applicableFactors = [];
      }
      r._hasOtherFactors = rateFactors.length > 0 && rateAdjustment === 0;
    });
    
    // Вычисляем минимумы с учётом сработавших факторов
    const minPayment = Math.min(...uniqueResults.map(r => r._displayMonthlyPayment));
    const minRate = Math.min(...uniqueResults.map(r => r._displayRate));
    // Обновляем сводку минимальными значениями
    summaryRate.textContent = (minRate * 100).toFixed(1) + '%';
    summaryPayment.textContent = formatMoney(minPayment);
    
    // Ограничиваем выдачу при первой загрузке
    let displayResults = uniqueResults;
    const hasMoreResults = isInitialLoad && uniqueResults.length > INITIAL_PROGRAMS_LIMIT;
    
    if (hasMoreResults) {
      displayResults = uniqueResults.slice(0, INITIAL_PROGRAMS_LIMIT);
      if (moreProgramsHint && showAllBtn) {
        const remaining = uniqueResults.length - INITIAL_PROGRAMS_LIMIT;
        showAllBtn.textContent = `Показать ещё ${remaining} программ`;
        moreProgramsHint.hidden = false;
      }
    } else {
      if (moreProgramsHint) moreProgramsHint.hidden = true;
    }
    
    displayResults.forEach((r) => {
      const tr = document.createElement('tr');
      const isBest = r._displayMonthlyPayment === minPayment;
      const specialBadge = r.program.isSpecial ? '<span class="badge badge-special">Застройщик</span> ' : '';
      
      // Формируем список доступных ЖК для сниппета
      let complexesHtml = '';
      if (r.showComplexesList && r.availableComplexes && r.availableComplexes.length > 0) {
        const maxShow = 3;
        const shown = r.availableComplexes.slice(0, maxShow);
        const remaining = r.availableComplexes.length - maxShow;
        
        const complexNames = shown.map(c => {
          const devName = c.developer ? cleanDeveloperName(c.developer) : '';
          return devName ? `${c.site_name} (${devName})` : c.site_name;
        }).join(', ');
        
        complexesHtml = `<div class="program-complexes">ЖК: ${complexNames}`;
        if (remaining > 0) {
          complexesHtml += ` <span class="more-complexes">ещё ${remaining}</span>`;
        }
        complexesHtml += '</div>';
      }
      
      // Формируем отображение ставки (используем предвычисленные значения)
      let rateDisplay;
      if (r._rateAdjustment > 0) {
        const tooltip = r._applicableFactors.map(f => `+${f.rate}%: ${f.reason}`).join('\n');
        rateDisplay = `от ${(r.program.rate * 100).toFixed(1)}% <span class="rate-adjustment" title="${tooltip}">+${r._rateAdjustment}%</span>`;
      } else {
        // Показываем предупреждение только если есть неприменимые факторы
        const rateWarningBadge = r._hasOtherFactors 
          ? ' <span class="badge badge-rate-warning" title="Есть факторы, повышающие ставку">+</span>' 
          : '';
        rateDisplay = `от ${(r.program.rate * 100).toFixed(1)}%${rateWarningBadge}`;
      }
      
      tr.innerHTML = `
        <td>${specialBadge}${r.program.name}<br><small class="text-muted">${cleanDeveloperName(r.program.source)}</small>${complexesHtml}</td>
        <td>${rateDisplay}</td>
        <td class="number ${isBest ? 'best' : ''}">${formatMoney(r._displayMonthlyPayment)}</td>
        <td class="number">${formatMoney(r._displayOverpayment)}</td>
        <td class="number">${formatMoney(r._displayTotalToRepay)}</td>
      `;
      tr.addEventListener('click', () => openProgramModal(r));
      tr.title = 'Нажмите для просмотра деталей';
      mortgageTbody.appendChild(tr);
    });
  }

  // Рендер комбинированной ипотеки
  combinedCards.innerHTML = '';
  if (combinedResults.length === 0) {
    combinedEmpty.hidden = false;
  } else {
    combinedEmpty.hidden = true;
    combinedResults.forEach((result) => {
      combinedCards.appendChild(renderCombinedCard(result));
    });
  }
  
  // Автоматически переключаем на комбинированную ипотеку, если обычные программы пусты
  if (uniqueResults.length === 0 && combinedResults.length > 0) {
    switchTab('combined');
  }
  
  // Рендерим подсказки для ипотечных программ (передаём уже отфильтрованные данные)
  const mortgageHints = getMortgageHints(uniqueResults.length, baseFiltered, filtered);
  renderHints(mortgageHints, mortgageHintsContainer);
  
  // Рендерим рассрочки
  renderInstallments();
}

/**
 * Получить ЖК по siteId или siteName.
 */
function getComplexForInstallment(installment) {
  if (installment.siteId) {
    const complex = residentialComplexesList.find(c => c.site_id === installment.siteId);
    if (complex) return complex;
  }
  // Ищем по названию
  return residentialComplexesList.find(c => 
    c.site_name && installment.siteName && 
    c.site_name.toLowerCase() === installment.siteName.toLowerCase()
  );
}

/**
 * Фильтрация рассрочек по региону, застройщику, ЖК и размеру ПВ.
 */
function filterInstallments() {
  const { regionId, developerIdRaw, complex, price, downPayment } = getFormValues();
  
  // Рассчитываем процент ПВ пользователя
  const userDownPaymentPercent = price > 0 ? Math.round((downPayment / price) * 100) : 0;
  
  // Базовая фильтрация по ЖК/региону/застройщику
  let filtered;
  
  // Если выбран конкретный ЖК, фильтруем только по нему
  if (complex) {
    filtered = installmentsList.filter(inst => {
      if (inst.siteId && inst.siteId === complex.site_id) return true;
      if (inst.siteName && complex.site_name && 
          inst.siteName.toLowerCase() === complex.site_name.toLowerCase()) return true;
      return false;
    });
  } else {
    // Фильтруем по региону и/или застройщику через связь с ЖК
    filtered = installmentsList.filter(inst => {
      const linkedComplex = getComplexForInstallment(inst);
      
      // Если нет связи с ЖК и есть фильтры, исключаем
      if (!linkedComplex && (regionId || developerIdRaw)) return false;
      
      // Проверяем регион
      if (regionId && linkedComplex && !matchesRegion(linkedComplex.regionId, regionId)) {
        return false;
      }
      
      // Проверяем застройщика
      if (developerIdRaw && linkedComplex && String(linkedComplex.developer_id) !== developerIdRaw) {
        return false;
      }
      
      return true;
    });
  }
  
  // Фильтруем по размеру ПВ - показываем только рассрочки, для которых ПВ пользователя достаточен
  filtered = filtered.filter(inst => {
    // Если минимальный ПВ не указан, считаем что рассрочка доступна
    if (inst.initialPaymentPercent == null) return true;
    // Показываем рассрочку только если ПВ пользователя >= минимального требования
    return userDownPaymentPercent >= inst.initialPaymentPercent;
  });
  
  return filtered;
}

/**
 * Расчёт платежей по рассрочке.
 */
function calculateInstallmentPayments(installment, price) {
  const { paymentSchedule, monthlyPayment, initialPaymentPercent, periodMonths, interestRate } = installment;
  
  // Если есть распарсенный график платежей
  if (paymentSchedule && paymentSchedule.length > 0) {
    return paymentSchedule.map(p => ({
      ...p,
      amount: Math.round(price * p.percent / 100)
    }));
  }
  
  // Если есть ПВ и срок, рассчитываем простой график
  if (initialPaymentPercent != null && periodMonths != null && periodMonths > 0) {
    const downPaymentAmount = Math.round(price * initialPaymentPercent / 100);
    const remainingAmount = price - downPaymentAmount;
    
    // Если есть фиксированный ежемесячный платеж
    if (monthlyPayment) {
      const monthlyPaymentsTotal = monthlyPayment * periodMonths;
      const finalPayment = remainingAmount - monthlyPaymentsTotal;
      
      const schedule = [
        { percent: initialPaymentPercent, months: 0, label: 'Первый взнос', amount: downPaymentAmount }
      ];
      
      if (monthlyPaymentsTotal > 0 && monthlyPaymentsTotal < remainingAmount) {
        schedule.push({ 
          percent: null, 
          months: null, 
          label: `${formatMoney(monthlyPayment)}/мес. × ${periodMonths} мес.`, 
          amount: monthlyPaymentsTotal,
          isMonthly: true
        });
        if (finalPayment > 0) {
          schedule.push({ 
            percent: null, 
            months: periodMonths, 
            label: `Остаток через ${periodMonths} мес.`, 
            amount: finalPayment 
          });
        }
      } else {
        // Ежемесячный платеж покрывает всю сумму
        schedule.push({ 
          percent: null, 
          months: null, 
          label: `${formatMoney(monthlyPayment)}/мес.`, 
          amount: remainingAmount,
          isMonthly: true
        });
      }
      
      return schedule;
    }
    
    // Простой график: ПВ + остаток в конце
    return [
      { percent: initialPaymentPercent, months: 0, label: 'Первый взнос', amount: downPaymentAmount },
      { percent: 100 - initialPaymentPercent, months: periodMonths, label: `Остаток через ${periodMonths} мес.`, amount: remainingAmount }
    ];
  }
  
  // Если есть только ПВ
  if (initialPaymentPercent != null) {
    const downPaymentAmount = Math.round(price * initialPaymentPercent / 100);
    return [
      { percent: initialPaymentPercent, months: 0, label: 'Первый взнос', amount: downPaymentAmount },
      { percent: 100 - initialPaymentPercent, months: null, label: 'Остаток', amount: price - downPaymentAmount }
    ];
  }
  
  return null;
}

/**
 * Проверка, не истёк ли срок действия рассрочки.
 */
function isInstallmentActive(installment) {
  if (!installment.endDate) return true;
  const endDate = new Date(installment.endDate);
  return endDate >= new Date();
}

/**
 * Рендеринг рассрочек.
 */
function renderInstallments() {
  if (!installmentTbody || !installmentEmpty) return;
  
  const { price } = getFormValues();
  
  // Фильтруем рассрочки
  let filtered = filterInstallments();
  
  // Фильтруем истекшие
  filtered = filtered.filter(isInstallmentActive);
  
  // Сортируем: беспроцентные первыми, затем по размеру ПВ
  filtered.sort((a, b) => {
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    const pvA = a.initialPaymentPercent ?? 100;
    const pvB = b.initialPaymentPercent ?? 100;
    return pvA - pvB;
  });
  
  installmentTbody.innerHTML = '';
  
  if (filtered.length === 0) {
    installmentEmpty.hidden = false;
    // Рендерим подсказки для рассрочек даже при пустой выдаче
    const installmentHints = getInstallmentHints();
    renderHints(installmentHints, installmentHintsContainer);
    return;
  }
  
  installmentEmpty.hidden = true;
  
  filtered.forEach(inst => {
    const tr = document.createElement('tr');
    
    // Бейдж беспроцентной рассрочки
    const freeBadge = inst.isFree ? '<span class="badge badge-free">0%</span> ' : '';
    
    // ПВ
    const pvText = inst.initialPaymentPercent != null ? `от ${inst.initialPaymentPercent}%` : '—';
    
    // Срок
    let periodText = '—';
    if (inst.periodMonths) {
      if (inst.periodMonths >= 12) {
        const years = Math.floor(inst.periodMonths / 12);
        const months = inst.periodMonths % 12;
        periodText = months > 0 ? `${years} г. ${months} мес.` : `${years} г.`;
      } else {
        periodText = `${inst.periodMonths} мес.`;
      }
    }
    
    // Дата окончания
    let endDateText = '—';
    if (inst.endDate) {
      const date = new Date(inst.endDate);
      endDateText = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }
    
    // Расчёт платежей или описание
    const payments = calculateInstallmentPayments(inst, price);
    let conditionsHtml = '';
    
    if (payments && payments.length > 0) {
      // Показываем рассчитанный график
      conditionsHtml = '<div class="payment-schedule">';
      payments.forEach((p, idx) => {
        const isLast = idx === payments.length - 1;
        conditionsHtml += `<div class="payment-item${isLast ? ' payment-item-last' : ''}">`;
        conditionsHtml += `<span class="payment-label">${p.label}</span>`;
        conditionsHtml += `<span class="payment-amount">${formatMoney(p.amount)}</span>`;
        conditionsHtml += '</div>';
      });
      conditionsHtml += '</div>';
    } else {
      // Показываем текстовое описание
      conditionsHtml = `<div class="installment-description">${inst.longDescription || inst.shortDescription}</div>`;
    }
    
    // Связанный ЖК
    const linkedComplex = getComplexForInstallment(inst);
    const complexName = linkedComplex ? linkedComplex.site_name : inst.siteName;
    const developerName = linkedComplex?.developer ? cleanDeveloperName(linkedComplex.developer) : '';
    
    tr.innerHTML = `
      <td>
        ${freeBadge}${inst.shortDescription}
        <br><small class="text-muted">${complexName}${developerName ? ` (${developerName})` : ''}</small>
      </td>
      <td>${periodText}</td>
      <td>${pvText}</td>
      <td>${endDateText}</td>
      <td>${conditionsHtml}</td>
    `;
    
    // При клике показываем детали
    tr.addEventListener('click', () => openInstallmentModal(inst, payments));
    tr.title = 'Нажмите для просмотра деталей';
    tr.style.cursor = 'pointer';
    
    installmentTbody.appendChild(tr);
  });
  
  // Рендерим подсказки для рассрочек
  const installmentHints = getInstallmentHints();
  renderHints(installmentHints, installmentHintsContainer);
}

/**
 * Открыть модальное окно с информацией о рассрочке.
 */
function openInstallmentModal(installment, payments) {
  const { price, downPayment, term } = getFormValues();
  const linkedComplex = getComplexForInstallment(installment);
  
  modalProgramName.textContent = installment.shortDescription;
  
  // Параметры рассрочки
  const pvText = installment.initialPaymentPercent != null ? `${installment.initialPaymentPercent}%` : '—';
  let periodText = '—';
  if (installment.periodMonths) {
    if (installment.periodMonths >= 12) {
      const years = Math.floor(installment.periodMonths / 12);
      const months = installment.periodMonths % 12;
      periodText = months > 0 ? `${years} г. ${months} мес.` : `${years} г.`;
    } else {
      periodText = `${installment.periodMonths} мес.`;
    }
  }
  
  modalCalcParams.innerHTML = `
    <tr><th>Стоимость квартиры</th><td>${formatMoney(price)}</td></tr>
    <tr><th>ЖК</th><td>${linkedComplex?.site_name || installment.siteName}</td></tr>
    ${linkedComplex?.developer ? `<tr><th>Застройщик</th><td>${cleanDeveloperName(linkedComplex.developer)}</td></tr>` : ''}
    <tr><th>Минимальный ПВ</th><td>${pvText}</td></tr>
    <tr><th>Срок рассрочки</th><td>${periodText}</td></tr>
    <tr><th>Беспроцентная</th><td>${installment.isFree ? 'Да' : 'Нет'}</td></tr>
    ${installment.endDate ? `<tr><th>Действует до</th><td>${new Date(installment.endDate).toLocaleDateString('ru-RU')}</td></tr>` : ''}
  `;
  
  // Детали рассрочки
  let detailsHtml = '';
  
  if (payments && payments.length > 0) {
    detailsHtml += '<tr><th>График платежей</th><td><div class="payment-schedule-modal">';
    payments.forEach((p, idx) => {
      detailsHtml += `<div class="payment-item-modal">`;
      detailsHtml += `<span class="payment-step">${idx + 1}.</span>`;
      detailsHtml += `<span class="payment-label">${p.label}</span>`;
      detailsHtml += `<span class="payment-amount">${formatMoney(p.amount)}</span>`;
      if (p.percent != null) {
        detailsHtml += `<span class="payment-percent">(${p.percent}%)</span>`;
      }
      detailsHtml += '</div>';
    });
    detailsHtml += '</div></td></tr>';
  }
  
  if (installment.longDescription) {
    detailsHtml += `<tr><th>Условия</th><td>${cleanText(installment.longDescription)}</td></tr>`;
  }
  
  if (installment.interestRate) {
    detailsHtml += `<tr><th>Удорожание</th><td>${installment.interestRate}%</td></tr>`;
  }
  
  modalProgramDetails.innerHTML = detailsHtml || '<tr><td colspan="2">Дополнительная информация отсутствует</td></tr>';
  
  // Скрываем секцию ЖК в попапе (она не нужна для рассрочек)
  const complexesSectionEl = document.getElementById('modal-complexes-section');
  if (complexesSectionEl) {
    complexesSectionEl.innerHTML = '';
    complexesSectionEl.hidden = true;
  }
  
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function updateAll() {
  updateSliderBounds();
  renderResults();
}

function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  document.querySelector(`.tab[data-tab="${tabName}"]`)?.classList.add('active');
  document.getElementById(`tab-${tabName}`)?.classList.add('active');
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

/**
 * Сбросить флаг первой загрузки и перерисовать результаты.
 * Вызывается при любом взаимодействии пользователя с калькулятором.
 */
function onUserInteraction() {
  if (isInitialLoad) {
    isInitialLoad = false;
    if (moreProgramsHint) moreProgramsHint.hidden = true;
    renderResults();
  }
}

// Обработчик кнопки "Показать все программы"
showAllBtn?.addEventListener('click', () => {
  isInitialLoad = false;
  if (moreProgramsHint) moreProgramsHint.hidden = true;
  renderResults();
});

// Добавляем обработчики для сброса флага первой загрузки
[regionSelect, developerSelect, complexSelect, priceSlider, downSlider, termSlider, 
 hasChildrenCheckbox, isItSpecialistCheckbox].forEach(el => {
  el?.addEventListener('change', onUserInteraction);
});
[priceSlider, downSlider, termSlider].forEach(el => {
  el?.addEventListener('input', onUserInteraction);
});

initSelects();
updateComplexSelect();
updatePriceDisplay();
updateDownDisplay();
updateTermDisplay();
updateAll();

form.addEventListener('submit', (e) => {
  e.preventDefault();
  updateAll();
});
