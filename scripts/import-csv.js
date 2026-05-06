/**
 * Импорт ипотечных программ из CSV в JSON.
 * Запуск: npm run import-csv
 *
 * Исходные файлы в папке data/:
 *   - morgage.csv — стандартные программы банков
 *   - special_morgage.csv — специальные программы застройщиков с банками
 *
 * Результаты:
 *   - public/mortgage-programs.json — объединённый список программ с флагом isSpecial
 *   - public/residential-complexes.json — список ЖК с привязкой к банкам
 *   - public/banks.json — справочник банков
 */
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');
const CSV_STANDARD = path.join(DATA_DIR, 'morgage.csv');
const CSV_SPECIAL = path.join(DATA_DIR, 'special_morgage.csv');
const CSV_SITES = path.join(DATA_DIR, 'sites.csv');
const CSV_INSTALLMENTS = path.join(DATA_DIR, 'installment.csv');
const OUT_PATH = path.join(process.cwd(), 'public', 'mortgage-programs.json');
const OUT_COMPLEXES_PATH = path.join(process.cwd(), 'public', 'residential-complexes.json');
const OUT_BANKS_PATH = path.join(process.cwd(), 'public', 'banks.json');
const OUT_INSTALLMENTS_PATH = path.join(process.cwd(), 'public', 'installments.json');

/** Парсинг одной строки CSV с учётом кавычек (поля с запятыми в кавычках). */
function parseCSVLine(line) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      i++;
      let field = '';
      while (i < line.length) {
        if (line[i] === '"') {
          i++;
          if (line[i] === '"') {
            field += '"';
            i++;
          } else break;
        } else {
          field += line[i++];
        }
      }
      out.push(field.trim());
      if (line[i] === ',') i++;
    } else {
      let field = '';
      while (i < line.length && line[i] !== ',') field += line[i++];
      out.push(field.trim());
      if (line[i] === ',') i++;
    }
  }
  return out;
}

/** Разбить CSV на логические строки (учёт кавычек и переносов внутри полей). */
function splitCSVRecords(content) {
  const records = [];
  let start = 0;
  let i = 0;
  while (i < content.length) {
    const c = content[i];
    if (c === '"') {
      i++;
      while (i < content.length) {
        if (content[i] === '"') {
          i++;
          if (content[i] === '"') i++;
          else break;
        } else i++;
      }
      continue;
    }
    if (c === '\n' || c === '\r') {
      records.push(content.slice(start, i).trim());
      if (content[i] === '\r' && content[i + 1] === '\n') i++;
      i++;
      start = i;
      continue;
    }
    i++;
  }
  if (start < content.length) records.push(content.slice(start).trim());
  return records.filter((r) => r.length > 0);
}

function parseCSV(content, skipSecondRow = true) {
  // Срезаем UTF-8 BOM, чтобы первая колонка не получала префикс \uFEFF.
  if (content.charCodeAt(0) === 0xFEFF) content = content.slice(1);
  const records = splitCSVRecords(content);
  const header = records[0];
  const dataRecords = skipSecondRow ? records.slice(2) : records.slice(1);
  const headers = parseCSVLine(header);
  return dataRecords.map((line) => {
    const values = parseCSVLine(line);
    const obj = {};
    headers.forEach((h, j) => { obj[h] = values[j] ?? ''; });
    return obj;
  });
}

const col = (record, ...names) => {
  for (const n of names) {
    if (record[n] !== undefined && record[n] !== '') return record[n];
  }
  return '';
};

const num = (val) => {
  if (val === '' || val == null) return null;
  const s = String(val).replace(/\s/g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

/**
 * Парсинг JSON-поля с факторами ставки.
 * Входные данные: JSON массив объектов с полем "factor" и "increasing-rate"/"decreasing-rate"
 * Возвращает: массив объектов { factor: string, rate: number }
 */
const parseRateFactors = (val) => {
  if (!val || val === 'null' || val === '') return [];
  
  try {
    // Исправляем некорректный JSON (объекты через запятую без массива)
    let jsonStr = String(val).trim();
    
    // Попробуем исправить формат: [{...}{...}] -> [{...},{...}]
    if (!jsonStr.startsWith('[')) {
      jsonStr = '[' + jsonStr + ']';
    }
    jsonStr = jsonStr.replace(/\}\s*\{/g, '},{');
    
    const factors = JSON.parse(jsonStr);
    if (Array.isArray(factors)) {
      return factors
        .map(f => {
          const text = f.factor || '';
          // В новых данных используется reducing-rate вместо decreasing-rate.
          const rateStr = f['increasing-rate'] || f['decreasing-rate'] || f['reducing-rate'] || '';
          const rate = parseFloat(rateStr);
          if (text && !isNaN(rate) && rate > 0) {
            return { factor: text, rate };
          }
          return null;
        })
        .filter(Boolean);
    }
  } catch (e) {
    // Если не удалось распарсить JSON, возвращаем пустой массив
    return [];
  }
  
  return [];
};

/**
 * Нормализация названия банка в ID.
 */
function normalizeBankName(name) {
  if (!name) return null;
  const lower = name.toLowerCase().trim();
  
  if (lower.includes('сбербанк') || lower.includes('sberbank')) return 'sberbank';
  if (lower.includes('втб') || lower === 'vtb') return 'vtb';
  if (lower.includes('московский кредитный') || lower.includes('мкб')) return 'mkb';
  if (lower.includes('альфа') || lower.includes('alfa') || lower.includes('alpha')) return 'alfa';
  if (lower.includes('райффайзен') || lower.includes('raiffeisen')) return 'raiffeisen';
  if (lower.includes('газпром')) return 'gazprombank';
  if (lower.includes('росбанк')) return 'rosbank';
  if (lower.includes('совком')) return 'sovcombank';
  if (lower.includes('дом.рф') || lower.includes('домрф')) return 'domrf';
  if (lower.includes('россельхоз') || lower.includes('рсхб')) return 'rshb';
  if (lower.includes('промсвязь') || lower.includes('псб')) return 'psb';
  if (lower.includes('открытие')) return 'otkritie';
  if (lower.includes('убрир')) return 'ubrir';
  if (lower.includes('атб') || lower.includes('азиатско')) return 'atb';
  if (lower.includes('развития регионов') || lower.includes('вбрр')) return 'vbrr';
  if (lower.includes('банк россия')) return 'bank-rossiya';
  if (lower.includes('абсолют')) return 'absolut';
  if (lower.includes('уралсиб')) return 'uralsib';
  if (lower.includes('металлинвест')) return 'metallinvest';
  if (lower.includes('транскапитал')) return 'transcapital';
  if (lower.includes('хоум')) return 'home-credit';
  if (lower.includes('тинькофф') || lower.includes('тинькоff')) return 'tinkoff';
  if (lower.includes('почта')) return 'pochtabank';
  if (lower.includes('ренессанс')) return 'renessans';
  if (lower.includes('возрождение')) return 'vozrozhdenie';
  
  return null;
}

/**
 * Нормализация названия застройщика в ID.
 */
function normalizeDeveloperName(name) {
  if (!name) return 'other';
  const lower = name.toLowerCase().trim();
  
  if (lower.includes('пик')) return 'pik';
  if (lower.includes('лср')) return 'lsr';
  if (lower.includes('самолёт') || lower.includes('самолет')) return 'samolyot';
  if (lower.includes('а101')) return 'a101';
  if (lower.includes('setl')) return 'setl-group';
  if (lower.includes('цдс')) return 'cd-group';
  if (lower.includes('интеко')) return 'inteko';
  if (lower.includes('донстрой')) return 'donstroy';
  if (lower.includes('level')) return 'level-group';
  if (lower.includes('талан')) return 'talan';
  if (lower.includes('гранель')) return 'granel';
  if (lower.includes('кортрос')) return 'kortros';
  if (lower.includes('эталон')) return 'etalon';
  
  return 'other';
}

/**
 * Нормализация названия региона в ID.
 */
function normalizeRegionName(regionName) {
  if (!regionName) return 'other';
  const lower = regionName.toLowerCase().trim();
  
  // Москва и Московская область
  if (lower.includes('москва') && lower.includes('область')) return 'mo'; // "Москва и Московская область" -> mo
  if (lower === 'москва' || lower === 'г. москва') return 'moscow';
  if (lower.includes('московская область')) return 'mo';
  
  // Санкт-Петербург и Ленинградская область
  if (lower.includes('петербург') && lower.includes('область')) return 'lo'; // "СПб и ЛО" -> lo
  if (lower === 'санкт-петербург' || lower === 'г. санкт-петербург') return 'spb';
  if (lower.includes('ленинградская область')) return 'lo';
  
  // Республики
  if (lower.includes('адыгея')) return 'adygeya';
  if (lower.includes('алтай') && lower.includes('республика')) return 'altai';
  if (lower.includes('башкортостан')) return 'bashkortostan';
  if (lower.includes('бурятия')) return 'buryatia';
  if (lower.includes('дагестан')) return 'dagestan';
  if (lower.includes('ингушетия')) return 'ingushetia';
  if (lower.includes('кабардино-балкар')) return 'kabardino-balkaria';
  if (lower.includes('калмыкия')) return 'kalmykia';
  if (lower.includes('карачаево-черкес')) return 'karachay-cherkessia';
  if (lower.includes('карелия')) return 'karelia';
  if (lower.includes('коми')) return 'komi';
  if (lower.includes('крым')) return 'crimea';
  if (lower.includes('марий эл')) return 'mari-el';
  if (lower.includes('мордовия')) return 'mordovia';
  if (lower.includes('саха') || lower.includes('якутия')) return 'sakha';
  if (lower.includes('северная осетия') || lower.includes('алания')) return 'alania';
  if (lower.includes('татарстан')) return 'tatarstan';
  if (lower.includes('тыва')) return 'tyva';
  if (lower.includes('удмурт')) return 'udmurtia';
  if (lower.includes('хакасия')) return 'hakassia';
  if (lower.includes('чечен')) return 'chechnya';
  if (lower.includes('чувашск')) return 'chuvashia';
  
  // Края
  if (lower.includes('алтайский край')) return 'altai-krai';
  if (lower.includes('забайкальск')) return 'zabaykalsky';
  if (lower.includes('камчатск')) return 'kamchatka';
  if (lower.includes('краснодарск')) return 'krasnodar';
  if (lower.includes('красноярск')) return 'krasnoyarsk';
  if (lower.includes('пермск')) return 'perm';
  if (lower.includes('приморск')) return 'primorsky';
  if (lower.includes('ставропольск')) return 'stavropol';
  if (lower.includes('хабаровск')) return 'khabarovsk';
  
  // Области
  if (lower.includes('амурск')) return 'amur';
  if (lower.includes('архангельск')) return 'arkhangelsk';
  if (lower.includes('астраханск')) return 'astrakhan';
  if (lower.includes('белгородск')) return 'belgorod';
  if (lower.includes('брянск')) return 'bryansk';
  if (lower.includes('владимирск')) return 'vladimir';
  if (lower.includes('волгоградск')) return 'volgograd';
  if (lower.includes('вологодск')) return 'vologda';
  if (lower.includes('воронежск')) return 'voronezh';
  if (lower.includes('ивановск')) return 'ivanovo';
  if (lower.includes('иркутск')) return 'irkutsk';
  if (lower.includes('калининградск')) return 'kaliningrad';
  if (lower.includes('калужск')) return 'kaluga';
  if (lower.includes('кемеровск') || lower.includes('кузбасс')) return 'kemerovo';
  if (lower.includes('кировск')) return 'kirov';
  if (lower.includes('костромск')) return 'kostroma';
  if (lower.includes('курганск')) return 'kurgan';
  if (lower.includes('курск')) return 'kursk';
  if (lower.includes('липецк')) return 'lipetsk';
  if (lower.includes('магаданск')) return 'magadan';
  if (lower.includes('мурманск')) return 'murmansk';
  if (lower.includes('нижегородск')) return 'nizhny-novgorod';
  if (lower.includes('новгородск') && !lower.includes('нижегородск')) return 'novgorod';
  if (lower.includes('новосибирск')) return 'novosibirsk';
  if (lower.includes('омск')) return 'omsk';
  if (lower.includes('оренбургск')) return 'orenburg';
  if (lower.includes('орловск')) return 'oryol';
  if (lower.includes('пензенск')) return 'penza';
  if (lower.includes('псковск')) return 'pskov';
  if (lower.includes('ростовск')) return 'rostov';
  if (lower.includes('рязанск')) return 'ryazan';
  if (lower.includes('самарск')) return 'samara';
  if (lower.includes('саратовск')) return 'saratov';
  if (lower.includes('сахалинск')) return 'sakhalin';
  if (lower.includes('свердловск')) return 'sverdlovsk';
  if (lower.includes('смоленск')) return 'smolensk';
  if (lower.includes('тамбовск')) return 'tambov';
  if (lower.includes('тверск')) return 'tver';
  if (lower.includes('томск')) return 'tomsk';
  if (lower.includes('тульск')) return 'tula';
  if (lower.includes('тюменск')) return 'tyumen';
  if (lower.includes('ульяновск')) return 'ulyanovsk';
  if (lower.includes('челябинск')) return 'chelyabinsk';
  if (lower.includes('ярославск')) return 'yaroslavl';
  
  // Города федерального значения и АО
  if (lower.includes('севастополь')) return 'sevastopol';
  if (lower.includes('еврейск')) return 'jewish-ao';
  if (lower.includes('ненецк')) return 'nenets';
  if (lower.includes('ханты-мансийск') || lower.includes('югра')) return 'khanty-mansi';
  if (lower.includes('чукотск')) return 'chukotka';
  if (lower.includes('ямало-ненецк')) return 'yamalo-nenets';
  
  return 'other';
}

/**
 * Определение региона по названию застройщика или ЖК.
 * Примечание: эта функция даёт приблизительные данные, 
 * для точности регион должен быть указан в источнике.
 */
function guessRegionFromContext(developerName, complexName) {
  const text = `${developerName} ${complexName}`.toLowerCase();
  
  // Москва и область
  if (text.includes('мск') || text.includes('москв') || text.includes('медведково') || 
      text.includes('бунин') || text.includes('саларьево')) return 'moscow';
  if (text.includes('люберц') || text.includes('балашиха') || text.includes('химки') ||
      text.includes('подмосков')) return 'mo';
  
  // Санкт-Петербург
  if (text.includes('спб') || text.includes('петербург') || text.includes('питер')) return 'spb';
  if (text.includes('ленобл') || text.includes('ленинградск')) return 'lo';
  
  // Другие регионы
  if (text.includes('тюмен')) return 'tyumen';
  if (text.includes('пермь') || text.includes('пермск')) return 'perm';
  if (text.includes('брянск')) return 'bryansk';
  if (text.includes('казан')) return 'tatarstan';
  if (text.includes('екатеринбург') || text.includes('свердловск')) return 'sverdlovsk';
  if (text.includes('новосибирск')) return 'novosibirsk';
  if (text.includes('краснодар')) return 'krasnodar';
  if (text.includes('сочи')) return 'krasnodar';
  
  // По умолчанию — Москва (большинство ЖК)
  return 'moscow';
}

/**
 * Парсинг списка банков из строки (могут быть разделены ; или ,).
 */
function parseBanksList(banksStr) {
  if (!banksStr) return [];
  const parts = banksStr.split(/[;,]/).map(s => s.trim()).filter(Boolean);
  const bankIds = [];
  const seenIds = new Set();
  
  for (const part of parts) {
    const id = normalizeBankName(part);
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      bankIds.push(id);
    }
  }
  
  return bankIds;
}

/** Парсинг стандартного CSV (morgage.csv). */
function loadStandardPrograms() {
  if (!fs.existsSync(CSV_STANDARD)) {
    console.warn(`Файл не найден: ${CSV_STANDARD}`);
    return [];
  }
  const csvContent = fs.readFileSync(CSV_STANDARD, 'utf8');
  const records = parseCSV(csvContent);
  const programs = [];
  const seen = new Set();

  for (const row of records) {
    if (row.bank_id === 'string' || row.name === 'string') continue;

    const propertyType = col(row, 'Тип недвижимости');
    if (!propertyType || !propertyType.includes('Новостройка')) continue;

    const programName = col(row, 'Название ипотеки');
    const bankName = col(row, 'name');
    const rateVal = num(col(row, 'Минимальная ставка, %'));
    const specialRate = num(col(row, 'Специальная ставка, %'));
    const rate = rateVal ?? specialRate;
    if (rate == null || rate <= 0) continue;

    const minDown = num(col(row, 'Минимальный первоначальный взнос, %'));
    const maxLoanRaw = col(row, 'Максимальная сумма кредита, ₽');
    const maxLoan = num(String(maxLoanRaw).replace(/\s/g, ''));
    const maxTermYears = num(col(row, 'Максимальный срок кредита, лет'));
    const minTermYears = num(col(row, 'Минимальный срок кредита, лет'));

    const requiresChildren = /Семейная|семейная|семьи|ребенк|детей/i.test(programName);

    const id = `std-${row.program_id || row.bank_id}-${(programName || '').slice(0, 15)}`.replace(/\s/g, '-');
    const key = `${row.bank_id}-${row.program_id}-${programName}`;
    if (seen.has(key)) continue;
    seen.add(key);

    programs.push({
      id: id.slice(0, 50),
      name: programName || 'Ипотека',
      bankName: bankName || '',
      rate: rate / 100,
      minDownPaymentPercent: minDown != null ? minDown : 10,
      maxLoan: maxLoan != null ? maxLoan : null,
      maxTermYears: maxTermYears != null ? maxTermYears : 30,
      minTermYears: minTermYears != null ? minTermYears : 1,
      requiresChildren: !!requiresChildren,
      source: bankName || 'Банк',
      isSpecial: false,
      // Дополнительные поля для попапа
      details: {
        security: col(row, 'Обеспечение') || '',
        rateDescription: col(row, 'Описание ставок') || '',
        incomeConfirmation: col(row, 'Подтверждение дохода') || '',
        specialRate: col(row, 'Специальная ставка, %') || '',
        specialConditions: col(row, 'Специальные условия') || '',
        decisionValidityMonths: col(row, 'Срок действия решения, мес') || '',
        specialRateValidityMonths: col(row, 'Срок действия спец ставки, мес') || '',
        mortgageType: col(row, 'Тип ипотеки') || '',
        propertyType: col(row, 'Тип недвижимости') || '',
        paymentType: col(row, 'Тип платежа') || '',
        propertyRequirements: col(row, 'Требования по объекту недвижимости') || '',
        rateIncreaseFactors: parseRateFactors(col(row, 'Факторы, повышающие базовую ставку')),
        rateDecreaseFactors: parseRateFactors(col(row, 'Факторы, снижающие базовую ставку')),
      },
    });
  }
  return programs;
}

/**
 * Нормализация текста названия застройщика для key-сравнения между
 * sites.csv и special_morgage.csv. Снимает "!!!", "(!!!)" и схлопывает
 * пробелы, приводит к нижнему регистру.
 */
function normDeveloperText(name) {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/\s*\(!!!\)\s*/g, ' ')
    .replace(/\s*!!!\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Построить маппинги для резолвинга developer_id у спец-программ:
 *   - siteIdToDevId: site_id → developer_id (через sites.csv)
 *   - nameToDevId: нормализованное имя застройщика → developer_id
 *
 * Второе нужно, когда у спец-программы site_id не присутствует в sites.csv
 * (старые/закрытые ЖК), но текст застройщика совпадает с известным.
 */
function buildDeveloperMaps(complexes) {
  const siteIdToDevId = new Map();
  const nameToDevId = new Map();
  for (const c of complexes) {
    const devId = c.developer_id;
    if (devId == null || !Number.isFinite(devId)) continue;
    if (c.site_id != null) siteIdToDevId.set(c.site_id, devId);
    if (c.developer) {
      const norm = normDeveloperText(c.developer);
      if (norm && !nameToDevId.has(norm)) nameToDevId.set(norm, devId);
    }
  }
  return { siteIdToDevId, nameToDevId };
}

/**
 * Парсинг специального CSV (special_morgage.csv).
 *
 * В новой схеме одна запись = одна (sales_id, site_id) пара. Одна и та же
 * программа повторяется для разных ЖК; здесь группируем такие повторы и
 * собираем siteIds + developerIds для каждой уникальной программы.
 */
function loadSpecialPrograms(developerMaps = { siteIdToDevId: new Map(), nameToDevId: new Map() }) {
  if (!fs.existsSync(CSV_SPECIAL)) {
    console.warn(`Файл не найден: ${CSV_SPECIAL}`);
    return [];
  }
  const csvContent = fs.readFileSync(CSV_SPECIAL, 'utf8');
  const records = parseCSV(csvContent);
  const byKey = new Map();
  const { siteIdToDevId, nameToDevId } = developerMaps;

  for (const row of records) {
    if (row.sales_id === 'string' || col(row, 'Название') === 'string') continue;

    const programName = col(row, 'Название');
    const bankName = col(row, 'Банки');
    const developer = col(row, 'Застройщик');
    const rateFirstYear = num(col(row, 'Ставка по ипотеке на первый год, %'));
    const rateFrom = num(col(row, 'Ставка по ипотеке от, %'));
    const rate = rateFirstYear ?? rateFrom;
    if (rate == null || rate <= 0) continue;

    const noDownPayment = String(col(row, 'Можно без первоначального взноса')).toUpperCase() === 'TRUE';
    const minDown = noDownPayment ? 0 : (num(col(row, 'Первоначальный взнос по ипотеке от, %')) ?? 10);
    const maxLoanRaw = col(row, 'Максимальная сумма ипотеки');
    const maxLoan = num(String(maxLoanRaw).replace(/\s/g, ''));
    const maxTermYears = num(col(row, 'Максимальный срок кредита, лет'));

    const mortgageType = col(row, 'Тип ипотеки');
    const requiresChildren = /Семейная|семейная|семьи|ребенк|детей/i.test(programName + ' ' + mortgageType);

    const source = [developer, bankName].filter(Boolean).join(' + ') || 'Застройщик + Банк';

    const siteIdRaw = col(row, 'site_id');
    const siteId = siteIdRaw ? parseInt(siteIdRaw, 10) : null;

    // Резолвим developer_id (числовой) — сначала через site_id, потом через
    // нормализованное имя застройщика. Нужно для последующего матчинга
    // спец-программ к ЖК в калькуляторе по точному developer_id.
    let devId = null;
    if (Number.isFinite(siteId) && siteIdToDevId.has(siteId)) {
      devId = siteIdToDevId.get(siteId);
    } else {
      const norm = normDeveloperText(developer);
      if (norm && nameToDevId.has(norm)) devId = nameToDevId.get(norm);
    }

    // Программу идентифицируем по застройщику, банку, названию, ставке, типу
    // и обязательным условиям — иначе можем склеить разные акции.
    const key = [
      developer, bankName, programName, mortgageType,
      rate, minDown, maxLoan ?? '', maxTermYears ?? '',
      col(row, 'Дата окончания') || '',
    ].join('|');

    let entry = byKey.get(key);
    if (!entry) {
      const id = `spec-${row.sales_id || ''}-${(programName || '').slice(0, 15)}`.replace(/\s/g, '-');
      entry = {
        id: id.slice(0, 50),
        name: programName || 'Специальная ипотека',
        bankName: bankName || '',
        developer: developer || '',
        rate: rate / 100,
        minDownPaymentPercent: minDown,
        maxLoan: maxLoan != null ? maxLoan : null,
        maxTermYears: maxTermYears != null ? maxTermYears : 30,
        minTermYears: 1,
        requiresChildren: !!requiresChildren,
        source,
        isSpecial: true,
        siteIds: [],
        developerIds: [],
        details: {
          description: col(row, 'Описание') || '',
          mortgageType: mortgageType || '',
          endDate: col(row, 'Дата окончания') || '',
        },
      };
      byKey.set(key, entry);
    }

    if (Number.isFinite(siteId) && !entry.siteIds.includes(siteId)) {
      entry.siteIds.push(siteId);
    }
    if (devId != null && !entry.developerIds.includes(devId)) {
      entry.developerIds.push(devId);
    }
  }

  return Array.from(byKey.values());
}

/**
 * Загрузка жилых комплексов из sites.csv.
 * Формат CSV: site_id,region,site_name,build_status,developer,developer_id,banks
 */
function loadResidentialComplexes() {
  if (!fs.existsSync(CSV_SITES)) {
    console.warn(`Файл не найден: ${CSV_SITES}`);
    return [];
  }
  const csvContent = fs.readFileSync(CSV_SITES, 'utf8');
  // sites.csv теперь содержит вторую строку с типами колонок (string,string,...).
  const records = parseCSV(csvContent);
  
  const complexes = [];
  const seenIds = new Set();
  
  for (const row of records) {
    const siteId = parseInt(col(row, 'site_id'), 10);
    if (!siteId || isNaN(siteId)) continue;
    if (seenIds.has(siteId)) continue;
    seenIds.add(siteId);
    
    const siteName = col(row, 'site_name');
    const regionName = col(row, 'region');
    const developer = col(row, 'developer');
    const developerIdRaw = col(row, 'developer_id');
    const banksStr = col(row, 'banks');
    
    const regionId = normalizeRegionName(regionName);
    const developerId = normalizeDeveloperName(developer);
    const bankIds = parseBanksList(banksStr);
    
    complexes.push({
      site_id: siteId,
      site_name: siteName || `ЖК #${siteId}`,
      developer: developer || '',
      developer_id: developerIdRaw ? parseInt(developerIdRaw, 10) : null,
      developerId,
      regionId,
      bankIds,
    });
  }
  
  return complexes;
}

/**
 * Извлечение уникальных банков из обоих CSV файлов.
 */
function loadBanks() {
  const banksMap = new Map();
  
  // Предустановленные банки
  const predefinedBanks = [
    { id: 'sberbank', name: 'Сбербанк' },
    { id: 'vtb', name: 'ВТБ' },
    { id: 'mkb', name: 'Московский кредитный банк' },
    { id: 'alfa', name: 'Альфа-Банк' },
    { id: 'raiffeisen', name: 'Райффайзен Банк' },
    { id: 'gazprombank', name: 'Газпромбанк' },
    { id: 'rosbank', name: 'Росбанк' },
    { id: 'sovcombank', name: 'Совкомбанк' },
    { id: 'domrf', name: 'Банк ДОМ.РФ' },
    { id: 'rshb', name: 'Россельхозбанк' },
    { id: 'psb', name: 'Промсвязьбанк' },
    { id: 'otkritie', name: 'Банк Открытие' },
    { id: 'ubrir', name: 'УБРиР' },
    { id: 'atb', name: 'АТБ' },
    { id: 'vbrr', name: 'Всероссийский банк развития регионов' },
    { id: 'bank-rossiya', name: 'Банк Россия' },
    { id: 'absolut', name: 'Абсолют Банк' },
    { id: 'uralsib', name: 'Уралсиб' },
    { id: 'metallinvest', name: 'Металлинвестбанк' },
    { id: 'transcapital', name: 'Транскапиталбанк' },
    { id: 'home-credit', name: 'Хоум Банк' },
    { id: 'tinkoff', name: 'Тинькофф' },
    { id: 'pochtabank', name: 'Почта Банк' },
    { id: 'renessans', name: 'Ренессанс Кредит' },
    { id: 'vozrozhdenie', name: 'Банк Возрождение' },
  ];
  
  for (const bank of predefinedBanks) {
    banksMap.set(bank.id, bank);
  }
  
  // Дополнительно извлечь из CSV
  const extractFromCSV = (csvPath) => {
    if (!fs.existsSync(csvPath)) return;
    const content = fs.readFileSync(csvPath, 'utf8');
    const records = parseCSV(content);
    
    for (const row of records) {
      // Из morgage.csv
      const bankNameStd = col(row, 'name');
      if (bankNameStd && bankNameStd !== 'string') {
        const id = normalizeBankName(bankNameStd);
        if (id && !banksMap.has(id)) {
          banksMap.set(id, { id, name: bankNameStd });
        }
      }
      
      // Из special_morgage.csv
      const banksStr = col(row, 'Банки');
      if (banksStr && banksStr !== 'string') {
        const parts = banksStr.split(/[;,]/).map(s => s.trim()).filter(Boolean);
        for (const part of parts) {
          const id = normalizeBankName(part);
          if (id && !banksMap.has(id)) {
            banksMap.set(id, { id, name: part });
          }
        }
      }
    }
  };
  
  extractFromCSV(CSV_STANDARD);
  extractFromCSV(CSV_SPECIAL);
  
  return Array.from(banksMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

/**
 * Парсинг графика платежей из long_description.
 * Пытается извлечь структурированную информацию о платежах.
 */
function parsePaymentSchedule(description) {
  if (!description) return null;
  
  const text = description.toLowerCase();
  const schedule = [];
  
  // Паттерн 1: Схема X/Y/Z (например, "30/20/20/30", "50/50")
  const schemeMatch = description.match(/(\d+)\/(\d+)(?:\/(\d+))?(?:\/(\d+))?/);
  if (schemeMatch) {
    const parts = [schemeMatch[1], schemeMatch[2], schemeMatch[3], schemeMatch[4]].filter(Boolean).map(Number);
    const sum = parts.reduce((a, b) => a + b, 0);
    if (sum === 100) {
      let months = 0;
      parts.forEach((percent, idx) => {
        schedule.push({
          percent,
          months,
          label: idx === 0 ? 'сразу' : `через ${months} мес.`
        });
        // Примерно оцениваем интервал между платежами
        if (parts.length === 2) months += 6;
        else if (parts.length === 3) months += 4;
        else months += 3;
      });
      return schedule.length > 0 ? schedule : null;
    }
  }
  
  // Паттерн 2: Процентные платежи с указанием времени
  // "ПВ — 50%, остаток через 6 мес."
  // "30% — сразу, 20% через 4 мес., 50% остаток"
  // "Первый взнос 30%, промежуточный платеж 20% через 4 мес."
  
  // Собираем все упоминания процентов с контекстом
  const percentPatterns = [
    // ПВ/первый взнос X%
    /(?:пв|первый взнос|первоначальный взнос|первый платеж|первый платёж)[^\d]*(\d+)\s*%/gi,
    // X% — сразу / первый
    /(\d+)\s*%\s*[—–-]\s*(?:сразу|первый|в течение)/gi,
    // второй/промежуточный платеж X%
    /(?:второй|промежуточный|следующий)\s*(?:платеж|платёж|взнос)[^\d]*(\d+)\s*%/gi,
    // остаток X% или X% остаток
    /(?:остаток|оставшиеся|оставшаяся)[^\d]*(\d+)\s*%/gi,
    /(\d+)\s*%\s*(?:остаток|остальное)/gi,
    // через N мес. X%
    /через\s*(\d+)\s*мес[^\d]*(\d+)\s*%/gi,
    // X% через N мес.
    /(\d+)\s*%[^\d]*через\s*(\d+)\s*мес/gi,
  ];
  
  // Простой парсинг для типичных паттернов
  // "ПВ — 50%, остаток через 6 мес."
  const pvMatch = text.match(/(?:пв|первый взнос|первоначальный взнос)[^\d]*(\d+)\s*%/i);
  const остатокMatch = text.match(/остаток[^\d]*через\s*(\d+)\s*мес/i);
  
  if (pvMatch && остатокMatch) {
    const pv = parseInt(pvMatch[1], 10);
    const months = parseInt(остатокMatch[1], 10);
    if (pv > 0 && pv < 100) {
      return [
        { percent: pv, months: 0, label: 'сразу' },
        { percent: 100 - pv, months, label: `через ${months} мес.` }
      ];
    }
  }
  
  // "Первый взнос — 50%. Остаток — через 6 мес."
  const firstMatch = text.match(/(?:первый|первоначальный)\s*(?:взнос|платеж|платёж)[^\d]*(\d+)\s*%/i);
  const secondMatch = text.match(/(?:остаток|второй)[^\d]*через\s*(\d+)\s*мес/i);
  
  if (firstMatch && secondMatch) {
    const first = parseInt(firstMatch[1], 10);
    const months = parseInt(secondMatch[1], 10);
    if (first > 0 && first < 100) {
      return [
        { percent: first, months: 0, label: 'сразу' },
        { percent: 100 - first, months, label: `через ${months} мес.` }
      ];
    }
  }
  
  // Паттерн для трёхэтапных платежей
  // "ПВ — 30%. Второй платёж — 20% на 6 мес. Третий платёж — 50% на 12 мес."
  const tripleMatch = text.match(/(?:пв|первый|первоначальный)[^\d]*(\d+)\s*%.*(?:второй|промежуточный)[^\d]*(\d+)\s*%[^\d]*(?:на|через)\s*(\d+)\s*мес.*(?:третий|остаток|последний)[^\d]*(\d+)\s*%[^\d]*(?:на|через)\s*(\d+)\s*мес/i);
  
  if (tripleMatch) {
    const [, first, second, secondMonths, third, thirdMonths] = tripleMatch.map((v, i) => i > 0 ? parseInt(v, 10) : v);
    if (first + second + third === 100) {
      return [
        { percent: first, months: 0, label: 'сразу' },
        { percent: second, months: secondMonths, label: `через ${secondMonths} мес.` },
        { percent: third, months: thirdMonths, label: `через ${thirdMonths} мес.` }
      ];
    }
  }
  
  // Паттерн 4: Четырёхэтапные платежи (25% * 4)
  const quadMatch = text.match(/(\d+)\s*%[^\d]*(?:в течение|сразу).*(\d+)\s*%[^\d]*через\s*(\d+)\s*мес.*(\d+)\s*%[^\d]*через\s*(\d+)\s*мес.*(\d+)\s*%[^\d]*через\s*(\d+)\s*мес/i);
  
  if (quadMatch) {
    const [, p1, p2, m2, p3, m3, p4, m4] = quadMatch.map((v, i) => i > 0 ? parseInt(v, 10) : v);
    if (p1 + p2 + p3 + p4 === 100) {
      return [
        { percent: p1, months: 0, label: 'сразу' },
        { percent: p2, months: m2, label: `через ${m2} мес.` },
        { percent: p3, months: m3, label: `через ${m3} мес.` },
        { percent: p4, months: m4, label: `через ${m4} мес.` }
      ];
    }
  }
  
  return null;
}

/**
 * Извлечение фиксированного ежемесячного платежа из описания.
 */
function parseMonthlyPayment(description) {
  if (!description) return null;
  
  // "ежемесячный платеж 30000 руб."
  // "ежемесячно 0.5% от суммы"
  // "платеж от 25000 руб. в мес."
  const match = description.match(/(?:ежемесячн|платеж|платёж)[^\d]*(\d+(?:\s*\d+)*)\s*(?:руб|₽)/i);
  if (match) {
    const amount = parseInt(match[1].replace(/\s/g, ''), 10);
    if (amount > 0) return amount;
  }
  
  return null;
}

/**
 * Извлечение процента удорожания из описания.
 */
function parseInterestRate(description) {
  if (!description) return null;
  
  // "удорожание 8%"
  // "процентная ставка 8%"
  // "с удорожанием на остаток"
  const match = description.match(/(?:удорожание|ставка)[^\d]*(\d+(?:[.,]\d+)?)\s*%/i);
  if (match) {
    const rate = parseFloat(match[1].replace(',', '.'));
    if (rate > 0) return rate;
  }
  
  return null;
}

/**
 * Очистка текста описания от лишних символов.
 */
function cleanDescription(text) {
  if (!text) return '';
  return text
    .replace(/\\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Эвристика: определение «беспроцентной» рассрочки по тексту.
 * Для "0%" требуем, чтобы цифра не была частью большего числа (иначе "30%"
 * ловится как ноль).
 */
function detectFreeInstallment(text) {
  if (!text) return false;
  return /беспроцентн|без переплат|без процентов|без удорожан|(?<![\d.])0\s*%/i.test(text);
}

/**
 * Парсинг срока рассрочки в месяцах из текста.
 * Поддерживает форматы: "на 6 мес.", "на 2 года", "12 мес.", "до 24 мес.",
 * "сроком 3 года", "на год", "на полгода".
 */
function parsePeriodMonths(text) {
  if (!text) return null;

  // \b в JS не срабатывает с кириллицей, поэтому используем явный лукахед.
  const NL = '(?![а-яА-Яa-zA-Z])';

  if (new RegExp(`(?:на|сроком(?:\\s+на)?)\\s+полгода${NL}`, 'i').test(text)) return 6;
  if (new RegExp(`(?:на|сроком(?:\\s+на)?)\\s+год(?:а|у)?${NL}`, 'i').test(text)) return 12;

  const yearsMatch = text.match(new RegExp(`(?:на|до|сроком(?:\\s+на)?)\\s*(\\d+)\\s*(?:лет|года|год)${NL}`, 'i'));
  if (yearsMatch) {
    const y = parseInt(yearsMatch[1], 10);
    if (y > 0 && y <= 50) return y * 12;
  }

  const monthsMatch = text.match(/(?:на|до|сроком(?:\s+на)?)\s*(\d+)\s*мес/i);
  if (monthsMatch) {
    const m = parseInt(monthsMatch[1], 10);
    if (m > 0 && m <= 240) return m;
  }

  const bareYearsMatch = text.match(new RegExp(`(\\d+)\\s*(?:лет|года|год)${NL}`, 'i'));
  if (bareYearsMatch) {
    const y = parseInt(bareYearsMatch[1], 10);
    if (y > 0 && y <= 50) return y * 12;
  }

  const bareMonthsMatch = text.match(/(\d+)\s*мес/i);
  if (bareMonthsMatch) {
    const m = parseInt(bareMonthsMatch[1], 10);
    if (m > 0 && m <= 240) return m;
  }

  return null;
}

/**
 * Парсинг минимального ПВ % из текста (когда нет в отдельной колонке).
 */
function parseInitialPercent(text) {
  if (!text) return null;
  const m = text.match(/(?:пв|первый\s+взнос|первоначальный\s+взнос)[^\d]{0,30}(\d+(?:[.,]\d+)?)\s*%/i);
  if (m) {
    const v = parseFloat(m[1].replace(',', '.'));
    if (v >= 0 && v <= 100) return v;
  }
  return null;
}

/**
 * Загрузка рассрочек из installment.csv.
 *
 * Новая схема совпадает со схемой special_morgage.csv (одна "таблица акций",
 * различаются по колонке "Тип акции"). Для калькулятора оставляем тот же
 * формат записи, что и раньше (siteId/siteName/shortDescription/...), но
 * вытаскиваем поля из новых колонок и доразбираем описание.
 */
function loadInstallments(sitesById) {
  if (!fs.existsSync(CSV_INSTALLMENTS)) {
    console.warn(`Файл не найден: ${CSV_INSTALLMENTS}`);
    return [];
  }

  const csvContent = fs.readFileSync(CSV_INSTALLMENTS, 'utf8');
  const records = parseCSV(csvContent);

  const installments = [];
  const seen = new Set();

  for (const row of records) {
    if (row.sales_id === 'string' || col(row, 'Название') === 'string') continue;

    // В новых данных тип объекта лежит в "Тип ипотеки": Квартира / Кладовая /
    // Паркинг и т.п. — берём только квартиры.
    const objectType = col(row, 'Тип ипотеки');
    if (!objectType || objectType.toLowerCase() !== 'квартира') continue;

    const salesId = col(row, 'sales_id');
    const siteIdRaw = col(row, 'site_id');
    const siteId = siteIdRaw ? parseInt(siteIdRaw, 10) : null;
    const developer = col(row, 'Застройщик');

    // Имя ЖК берём из sites.csv по site_id, иначе фоллбэк на застройщика.
    const linkedSite = siteId != null && sitesById ? sitesById.get(siteId) : null;
    const siteName = linkedSite?.site_name || developer || '';

    // Дедупликация по (sales_id, site_id) — одна и та же акция может прийти
    // несколько раз для одного ЖК (на всякий случай).
    const dedupKey = `${salesId}|${siteId ?? ''}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const shortDescription = col(row, 'Название');
    const longDescription = col(row, 'Описание');
    const stopDate = col(row, 'Дата окончания');

    // isFree: либо явно беспроцентная по тексту, либо в исходнике стояло TRUE
    // в "Можно без первоначального взноса" (запасной сигнал — реже подходит).
    const isFreeByText = detectFreeInstallment(`${shortDescription} ${longDescription}`);

    // Минимальный ПВ: предпочитаем явную колонку, иначе парсим из текста.
    const initialFromCol = num(col(row, 'Первоначальный взнос по ипотеке от, %'));
    const initialFromText = parseInitialPercent(`${shortDescription} ${longDescription}`);
    const initialPaymentPercent = initialFromCol != null ? initialFromCol : initialFromText;

    // Срок: специальной колонки нет, парсим из описания/названия.
    const periodMonths = parsePeriodMonths(`${shortDescription} ${longDescription}`);

    const paymentSchedule = parsePaymentSchedule(longDescription);
    const monthlyPayment = parseMonthlyPayment(longDescription);
    const interestRate = parseInterestRate(longDescription);

    installments.push({
      id: salesId ? `${salesId}-${siteId ?? 'na'}` : `inst-${siteId ?? 'na'}-${installments.length}`,
      siteId,
      siteName,
      developer: developer || '',
      shortDescription: shortDescription || 'Рассрочка',
      longDescription: cleanDescription(longDescription),
      endDate: stopDate || null,
      isFree: isFreeByText,
      periodMonths,
      initialPaymentPercent,
      paymentSchedule,
      monthlyPayment,
      interestRate,
    });
  }

  return installments;
}

function run() {
  // Сначала загружаем ЖК — нужны для резолвинга developer_id у спец-программ
  // и для подстановки siteName у рассрочек.
  const complexes = loadResidentialComplexes();
  const developerMaps = buildDeveloperMaps(complexes);

  const standard = loadStandardPrograms();
  const special = loadSpecialPrograms(developerMaps);
  const programs = [...standard, ...special];

  const outDir = path.dirname(OUT_PATH);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(OUT_PATH, JSON.stringify(programs, null, 2), 'utf8');
  console.log(`Записано ${programs.length} программ в ${OUT_PATH} (стандартных: ${standard.length}, специальных: ${special.length})`);

  fs.writeFileSync(OUT_COMPLEXES_PATH, JSON.stringify(complexes, null, 2), 'utf8');
  console.log(`Записано ${complexes.length} ЖК в ${OUT_COMPLEXES_PATH}`);

  const banks = loadBanks();
  fs.writeFileSync(OUT_BANKS_PATH, JSON.stringify(banks, null, 2), 'utf8');
  console.log(`Записано ${banks.length} банков в ${OUT_BANKS_PATH}`);

  const sitesById = new Map(complexes.map((c) => [c.site_id, c]));
  const installments = loadInstallments(sitesById);
  fs.writeFileSync(OUT_INSTALLMENTS_PATH, JSON.stringify(installments, null, 2), 'utf8');
  console.log(`Записано ${installments.length} рассрочек в ${OUT_INSTALLMENTS_PATH}`);
}

run();
