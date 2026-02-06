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
const OUT_PATH = path.join(process.cwd(), 'public', 'mortgage-programs.json');
const OUT_COMPLEXES_PATH = path.join(process.cwd(), 'public', 'residential-complexes.json');
const OUT_BANKS_PATH = path.join(process.cwd(), 'public', 'banks.json');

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
 * Возвращает: строку с маркированным списком факторов
 */
const parseRateFactors = (val) => {
  if (!val || val === 'null' || val === '') return '';
  
  try {
    // Исправляем некорректный JSON (объекты через запятую без массива)
    let jsonStr = String(val).trim();
    
    // Если это выглядит как массив JSON объектов
    if (jsonStr.startsWith('[')) {
      const factors = JSON.parse(jsonStr);
      if (Array.isArray(factors)) {
        return factors
          .map(f => {
            const text = f.factor || '';
            const rate = f['increasing-rate'] || f['decreasing-rate'] || '';
            return rate ? `${text} (+${rate}%)` : text;
          })
          .filter(Boolean)
          .join('\n• ');
      }
    }
    
    // Попробуем исправить формат: [{...}{...}] -> [{...},{...}]
    jsonStr = jsonStr.replace(/\}\s*\{/g, '},{');
    if (!jsonStr.startsWith('[')) jsonStr = '[' + jsonStr + ']';
    
    const factors = JSON.parse(jsonStr);
    if (Array.isArray(factors)) {
      const items = factors
        .map(f => {
          const text = f.factor || '';
          const rate = f['increasing-rate'] || f['decreasing-rate'] || '';
          return rate ? `${text} (+${rate}%)` : text;
        })
        .filter(Boolean);
      return items.length > 0 ? '• ' + items.join('\n• ') : '';
    }
  } catch (e) {
    // Если не удалось распарсить JSON, возвращаем исходный текст очищенный
    return String(val)
      .replace(/\[|\]|\{|\}/g, '')
      .replace(/"factor":\s*"/g, '')
      .replace(/"(increasing|decreasing)-rate":\s*"\d+"/g, '')
      .replace(/"uuid":\s*"[^"]+"/g, '')
      .replace(/,\s*,/g, ',')
      .replace(/\\n/g, '\n')
      .trim();
  }
  
  return '';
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

/** Парсинг специального CSV (special_morgage.csv). */
function loadSpecialPrograms() {
  if (!fs.existsSync(CSV_SPECIAL)) {
    console.warn(`Файл не найден: ${CSV_SPECIAL}`);
    return [];
  }
  const csvContent = fs.readFileSync(CSV_SPECIAL, 'utf8');
  const records = parseCSV(csvContent);
  const programs = [];
  const seen = new Set();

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
    const id = `spec-${row.sales_id || ''}-${(programName || '').slice(0, 15)}`.replace(/\s/g, '-');
    const key = `${row.sales_id}-${programName}-${bankName}`;
    if (seen.has(key)) continue;
    seen.add(key);

    programs.push({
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
      // Дополнительные поля для попапа
      details: {
        description: col(row, 'Описание') || '',
        mortgageType: mortgageType || '',
        endDate: col(row, 'Дата окончания') || '',
      },
    });
  }
  return programs;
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
  const records = parseCSV(csvContent, false); // Без пропуска второй строки
  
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

function run() {
  const standard = loadStandardPrograms();
  const special = loadSpecialPrograms();
  const programs = [...standard, ...special];

  const outDir = path.dirname(OUT_PATH);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  
  // Записать программы
  fs.writeFileSync(OUT_PATH, JSON.stringify(programs, null, 2), 'utf8');
  console.log(`Записано ${programs.length} программ в ${OUT_PATH} (стандартных: ${standard.length}, специальных: ${special.length})`);
  
  // Записать ЖК
  const complexes = loadResidentialComplexes();
  fs.writeFileSync(OUT_COMPLEXES_PATH, JSON.stringify(complexes, null, 2), 'utf8');
  console.log(`Записано ${complexes.length} ЖК в ${OUT_COMPLEXES_PATH}`);
  
  // Записать банки
  const banks = loadBanks();
  fs.writeFileSync(OUT_BANKS_PATH, JSON.stringify(banks, null, 2), 'utf8');
  console.log(`Записано ${banks.length} банков в ${OUT_BANKS_PATH}`);
}

run();
