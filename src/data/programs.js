/**
 * Ипотечные программы по умолчанию (если нет mortgage-programs.json из CSV).
 * Обновляйте ставки и лимиты по данным ЦБ и банков.
 */
export const defaultMortgagePrograms = [
  {
    id: 'family',
    name: 'Семейная ипотека',
    rate: 0.06,
    minDownPaymentPercent: 15,
    maxPrice: 12_000_000,
    maxPriceMoscow: 24_000_000,
    requiresChildren: true,
    source: 'Господдержка',
  },
  {
    id: 'it',
    name: 'IT-ипотека',
    rate: 0.05,
    minDownPaymentPercent: 10,
    maxPrice: 30_000_000,
    requiresChildren: false,
    source: 'Господдержка',
  },
  {
    id: 'far-east',
    name: 'Дальневосточная',
    rate: 0.02,
    minDownPaymentPercent: 0,
    maxPrice: 12_000_000,
    requiresChildren: false,
    source: 'Господдержка',
  },
  {
    id: 'standard',
    name: 'Стандартная (новостройка)',
    rate: 0.199,
    minDownPaymentPercent: 10,
    maxPrice: null,
    requiresChildren: false,
    source: 'Банки',
  },
];

/**
 * Рассрочки от застройщика (примеры).
 */
export const installments = [
  {
    id: 'zero-until-handover',
    name: 'Рассрочка 0% до сдачи дома',
    description: '30% — при брони, 70% — равными платежами до сдачи (без процентов).',
    minDownPaymentPercent: 30,
    termMonths: 24,
    noInterest: true,
  },
  {
    id: 'classic-12',
    name: 'Рассрочка на 12 месяцев',
    description: '50% — первоначальный взнос, остаток в течение 12 месяцев без переплаты.',
    minDownPaymentPercent: 50,
    termMonths: 12,
    noInterest: true,
  },
];

/**
 * Акции, применимые к квартире (примеры).
 */
export const promotions = [
  {
    id: 'discount-5',
    name: 'Скидка 5% при взносе от 30%',
    type: 'discount',
    discountPercent: 5,
    condition: 'Первоначальный взнос от 30%',
  },
  {
    id: 'parking',
    name: 'Паркинг в подарок',
    type: 'gift',
    description: 'Машиноместо при покупке квартиры от 10 млн ₽',
    minPrice: 10_000_000,
  },
  {
    id: 'compensation',
    name: 'Компенсация 500 000 ₽',
    type: 'compensation',
    amount: 500_000,
    condition: 'В счёт первоначального взноса по ипотеке',
  },
];
