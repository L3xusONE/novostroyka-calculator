import {
  parseDownPayment,
  getMortgageResults,
  getProgramLimits,
  filterProgramsByContext,
  filterProgramsByBanks,
  filterProgramsByComplex,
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

// Загрузка программ из JSON
fetch('/mortgage-programs.json')
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then((data) => {
    if (Array.isArray(data) && data.length > 0) mortgageProgramsList = data;
    updateAll();
  })
  .catch(() => {});

// Загрузка ЖК из JSON (если есть)
fetch('/residential-complexes.json')
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then((data) => {
    if (Array.isArray(data) && data.length > 0) {
      residentialComplexesList = data;
      // Обновляем селекты после загрузки данных ЖК
      updateDeveloperSelect(regionSelect.value);
      updateComplexSelect();
    }
  })
  .catch(() => {});

const form = document.getElementById('calc-form');
const resultsSection = document.getElementById('results');
const mortgageTbody = document.getElementById('mortgage-tbody');
const mortgageEmpty = document.getElementById('mortgage-empty');
const combinedCards = document.getElementById('combined-cards');
const combinedEmpty = document.getElementById('combined-empty');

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
 * Открыть модальное окно с информацией о программе.
 */
function openProgramModal(result) {
  const { program, monthlyPayment, overpayment, totalToRepay } = result;
  const { price, downPayment, term } = getFormValues();
  
  modalProgramName.textContent = program.name;
  
  // Параметры расчёта пользователя
  modalCalcParams.innerHTML = `
    <tr><th>Стоимость квартиры</th><td>${formatMoney(price)}</td></tr>
    <tr><th>Первоначальный взнос</th><td>${formatMoney(downPayment)} (${Math.round(downPayment / price * 100)}%)</td></tr>
    <tr><th>Сумма кредита</th><td>${formatMoney(price - downPayment)}</td></tr>
    <tr><th>Срок кредита</th><td>${term} лет</td></tr>
    <tr><th>Ставка</th><td>${(program.rate * 100).toFixed(2)}%</td></tr>
    <tr><th>Ежемесячный платёж</th><td>${formatMoney(monthlyPayment)}</td></tr>
    <tr><th>Переплата</th><td>${formatMoney(overpayment)}</td></tr>
    <tr><th>ПСК (общая сумма)</th><td>${formatMoney(totalToRepay)}</td></tr>
  `;
  
  // Детали программы
  let detailsHtml = '';
  
  if (program.isSpecial) {
    // Специальная ипотека - показываем название и описание
    detailsHtml += `<tr><th>Тип</th><td>Специальная программа от застройщика</td></tr>`;
    if (program.bankName) {
      detailsHtml += `<tr><th>Банк</th><td>${cleanText(program.bankName)}</td></tr>`;
    }
    if (program.developer) {
      detailsHtml += `<tr><th>Застройщик</th><td>${cleanText(program.developer)}</td></tr>`;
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
    // Рыночная ипотека - показываем все поля
    if (program.bankName) {
      detailsHtml += `<tr><th>Банк</th><td>${cleanText(program.bankName)}</td></tr>`;
    }
    const d = program.details || {};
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
    if (d.rateIncreaseFactors) detailsHtml += `<tr><th>Факторы, повышающие ставку</th><td>${cleanText(d.rateIncreaseFactors)}</td></tr>`;
    if (d.rateDecreaseFactors) detailsHtml += `<tr><th>Факторы, снижающие ставку</th><td>${cleanText(d.rateDecreaseFactors)}</td></tr>`;
  }
  
  modalProgramDetails.innerHTML = detailsHtml || '<tr><td colspan="2">Дополнительная информация недоступна</td></tr>';
  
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
  const downPayment = parseDownPayment(downInput.value, price);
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
 * Базовая фильтрация программ по ЖК/застройщику (без фильтра по типу программы).
 * Используется для комбинированной ипотеки.
 */
function getBaseFilteredPrograms() {
  const { regionId, developerId, developerName, complex } = getFormValues();
  let filtered = mortgageProgramsList;
  
  // Если выбран ЖК, фильтруем по банкам и региону ЖК
  if (complex) {
    filtered = filterProgramsByComplex(filtered, complex, normalizeBankName);
  } else {
    // Иначе фильтруем по контексту (застройщик)
    filtered = filterProgramsByContext(filtered, regionId, developerId, developerName);
  }
  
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
    opt.textContent = d.name.replace(/\s*\(!!!\)\s*|\s*!!!\s*/g, '').trim();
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
  updateDeveloperSelect(regionSelect.value);
  updateComplexSelect();
  updateAll();
});

developerSelect.addEventListener('change', () => {
  updateComplexSelect();
  updateAll();
});

complexSelect.addEventListener('change', onComplexChange);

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
  const pct = Number(downSlider.value);
  const price = Number(priceInput.value) || Number(priceSlider.value) || 0;
  const absoluteValue = Math.round(price * pct / 100);
  downInput.value = pct + '%';
  downValue.textContent = `${pct}% (${formatMoney(absoluteValue)})`;
  updateSliderProgress(downSlider);
}

function updateTermDisplay() {
  const years = Number(termSlider.value);
  termInput.value = years;
  termValue.textContent = years + (years === 1 ? ' год' : years < 5 ? ' года' : ' лет');
  updateSliderProgress(termSlider);
}

priceSlider.addEventListener('input', () => {
  updatePriceDisplay();
  updateDownDisplay(); // Обновить абсолютное значение ПВ при изменении цены
  updateAll();
});
downSlider.addEventListener('input', () => {
  updateDownDisplay();
  updateAll();
});
termSlider.addEventListener('input', () => {
  updateTermDisplay();
  updateAll();
});
hasChildrenCheckbox.addEventListener('change', updateAll);
isItSpecialistCheckbox.addEventListener('change', updateAll);

function updateSliderBounds() {
  const { term, hasChildren, regionId, complex } = getFormValues();
  const filtered = getFilteredPrograms();
  const effectiveRegionId = complex?.regionId || regionId;
  const limits = getProgramLimits(term, hasChildren, filtered, effectiveRegionId);
  const minDown = limits.minDownPaymentPercent ?? 0;
  downSlider.min = minDown;
  if (Number(downSlider.value) < minDown) {
    downSlider.value = minDown;
  }
  // Всегда обновляем отображение после изменения min, чтобы пересчитать прогресс
  updateDownDisplay();
  // Для комбинированной ипотеки не ограничиваем максимальную цену
  // так как сумму сверх лимита можно взять по рыночной ставке
  priceSlider.max = 50000000;
}

/**
 * Рендер карточки комбинированной ипотеки.
 */
function renderCombinedCard(result) {
  const card = document.createElement('div');
  card.className = 'combined-card';
  
  const { subsidizedPart, marketPart, combined, comparison } = result;
  
  // Получаем названия банков
  const subsidizedBank = subsidizedPart.program.bankName || subsidizedPart.program.source || '';
  const marketBank = marketPart.program.bankName || marketPart.program.source || '';
  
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
  
  return card;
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

  // Для обычной ипотеки используем строгую фильтрацию
  const mortgageResults = getMortgageResults(price, downPayment, term, hasChildren, filtered, effectiveRegionId);
  // Для комбинированной ипотеки используем базовую фильтрацию (льготная + рыночная)
  const combinedResults = getCombinedMortgageResults(price, downPayment, term, hasChildren, baseFiltered, effectiveRegionId);

  // Рендер обычных ипотечных программ (с дедупликацией)
  mortgageTbody.innerHTML = '';
  
  // Дедупликация: оставляем уникальные программы по имени + банку + ставке
  const seenPrograms = new Set();
  const uniqueResults = mortgageResults.filter((r) => {
    const key = `${r.program.name}|${r.program.bankName || r.program.source}|${r.program.rate}`;
    if (seenPrograms.has(key)) return false;
    seenPrograms.add(key);
    return true;
  });
  
  if (uniqueResults.length === 0) {
    mortgageEmpty.hidden = false;
    summaryPayment.textContent = '—';
  } else {
    mortgageEmpty.hidden = true;
    const minPayment = Math.min(...uniqueResults.map((r) => r.monthlyPayment));
    // Обновляем сводку минимальным платежом
    summaryPayment.textContent = formatMoney(minPayment);
    uniqueResults.forEach((r) => {
      const tr = document.createElement('tr');
      const isBest = r.monthlyPayment === minPayment;
      const specialBadge = r.program.isSpecial ? '<span class="badge badge-special">Застройщик</span> ' : '';
      tr.innerHTML = `
        <td>${specialBadge}${r.program.name}<br><small class="text-muted">${r.program.source}</small></td>
        <td>${(r.program.rate * 100).toFixed(1)}%</td>
        <td class="number ${isBest ? 'best' : ''}">${formatMoney(r.monthlyPayment)}</td>
        <td class="number">${formatMoney(r.overpayment)}</td>
        <td class="number">${formatMoney(r.totalToRepay)}</td>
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
