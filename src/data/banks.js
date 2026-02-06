/**
 * Справочник банков, работающих с ипотечными программами.
 * id — уникальный идентификатор для связи с ЖК и программами.
 */
export const banks = [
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
];

/**
 * Получить банк по ID.
 */
export function getBankById(bankId) {
  return banks.find((b) => b.id === bankId) || null;
}

/**
 * Получить название банка по ID.
 */
export function getBankName(bankId) {
  const bank = getBankById(bankId);
  return bank ? bank.name : bankId;
}

/**
 * Нормализовать название банка в ID.
 * Используется при импорте из CSV.
 */
export function normalizeBankName(name) {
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
  
  return null;
}
