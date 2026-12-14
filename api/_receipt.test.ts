import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readWebkassa } from './receipt.ts'

const pad = (s: string) => s.padEnd(48, ' ')

test('webkassa: portions become quantity, zero modifiers and codes are dropped', () => {
  const r = readWebkassa(
    [
      '                  ИП Пример                   ',
      '                  Сату/Продажа                  ',
      'УАҚЫТЫ/ВРЕМЯ: 22.05.2026 18:54:23               ',
      '*********************************************** ',
      'Шашлык [Sh] 4 порц.',
      '1 (Дана/Штука) x 11 160,00₸         = 11 160,00₸',
      '-фри Шашлык 3 порц.',
      '1 (Дана/Штука) x 0,00₸                   = 0,00₸',
      'Чай [Sh] 1 порц.',
      '2 (Дана/Штука) x 795,00₸            = 1 590,00₸',
      '------------------------------------------------',
      'Жалпы жеңілдік сомасы/Общая сумма скидки   0,00₸',
      'Жалпы үстеме сомасы/Общая сумма наценки 1 275,00₸',
      'БАРЛЫҒЫ/ИТОГО:          ',
      '              14 025,00₸',
    ].map(pad),
  )
  assert.deepEqual(r.items, [
    { name: 'Шашлык', qty: 4, price: 2790, sum: 11160 },
    { name: 'Чай', qty: 2, price: 795, sum: 1590 },
  ])
  assert.equal(r.place, 'ИП Пример')
  assert.equal(r.date, '2026-05-22T18:54:23')
  assert.equal(r.total, 14025)
  assert.equal(r.markup, 1275)
})

test('webkassa: wrapped names join, VAT lines are skipped, item discounts apply', () => {
  const r = readWebkassa(
    [
      'ТОО "Магазин"',
      '***********************************************',
      'Видеокарта 16GB GDDR7 128 bit 1x HDMI 2.1b 3x',
      'DP 2.1b (Гарантия - 12 мес.)',
      '1 (Дана/Штука) x 218 150,00₸       = 218 150,00₸',
      'GTIN: 4710562245189',
      '                             ҚҚС/НДС  30 089,66₸',
      'Кабель HDMI',
      '0,5 (Метр/Метр) x 2 000,00₸          = 1 000,00₸',
      'Жеңілдік/Скидка                         -200,00₸',
      '------------------------------------------------',
      'БАРЛЫҒЫ/ИТОГО:          219 150,00₸',
    ],
  )
  assert.deepEqual(r.items, [
    { name: 'Видеокарта 16GB GDDR7 128 bit 1x HDMI 2.1b 3x DP 2.1b (Гарантия - 12 мес.)', qty: 1, price: 218150, sum: 218150 },
    { name: 'Кабель HDMI', qty: 0.5, price: 1600, sum: 800 },
  ])
  assert.equal(r.total, 219150)
})
