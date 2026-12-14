import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReceiptText } from './parse.ts'

const lines = (r: ReturnType<typeof parseReceiptText>) => r.items.map((it) => `${it.name} ${it.qty}x${it.price}`)

test('guest bill: qty merged into the price is split by the subtotal', () => {
  const r = parseReceiptText(`ГОСТЕВОЙ СЧЕТ
Стол: 7                Заказ № 12
Наименование          Кол-во     Сумма
------------------------------------
Чай черный               1    1 500,00
Соус сырный              1250,00
Плов                     2    5 000,00
------------------------------------
Полная сумма:                 6 750,00
Надбавка "Обслуживание" (+10%):  +675,00
ИТОГО К ОПЛАТЕ:               7 425,00`)
  assert.deepEqual(lines(r), ['Чай черный 1x1500', 'Соус сырный 1x250', 'Плов 2x2500'])
  assert.equal(r.subtotal, 6750)
  assert.equal(r.service, 10)
  assert.equal(r.checked, true)
})

test('guest bill: a wrapped name is joined and a lost price is filled from the subtotal', () => {
  const r = parseReceiptText(`Наименование          Кол-во     Сумма
Лагман                   1    2 800,0
Медовик (порц            1    1 900,00
ия)
Морс домашний (кувш
14 700,00
ИТОГО К ОПЛАТЕ;       15 162,00`)
  assert.deepEqual(lines(r), ['Лагман 1x2800', 'Медовик (порция) 1x1900', 'Морс домашний (кувш 1x10000'])
  assert.equal(r.checked, true)
})

test('fiscal receipt: "=" prices, portions and zero-price modifiers', () => {
  const r = parseReceiptText(`ИП Пример
ПРОДАЖА №5                            #100
Шашлык [Sh] 3 порц.                 =6000.00
-рис Шашлык 1 порц.                    =0.00
Чай [Sh] 1 порц.                    =1590.90
///тест
ИТОГ                =7590.00
ПЛАТ. КАРТОЙ        =7590.00`)
  assert.deepEqual(lines(r), ['Шашлык 3x2000', 'Чай 1x1590'])
  assert.equal(r.checked, true)
})

test('shop receipt: "qty x price" lines and a misread total line', () => {
  const r = parseReceiptText(`Вода пл 0.5      2.000 х 300    600.00
Лед пищевой      4.000 х 550   2200.00
ОТВ                            2800.00
В том числе НДС 16%             386.21`)
  assert.deepEqual(lines(r), ['Вода пл 0.5 2x300', 'Лед пищевой 4x550'])
  assert.equal(r.subtotal, 2800)
  assert.equal(r.checked, true)
})
