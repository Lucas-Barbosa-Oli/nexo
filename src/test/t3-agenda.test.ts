import { describe, expect, it } from 'vitest'
import {
  dateKey,
  dateFromKey,
  nextMonth,
  monthDays,
  sameCommitment,
} from '../lib/agenda'

describe('datas locais', () => {
  it.each([
    '2024-02-29',
    '2025-12-31',
    '2026-01-01',
    '2026-02-01',
    '2026-10-05',
  ])('preserva a chave %s na conversão de ida e volta', key => {
    const date = dateFromKey(key)
    const [year, month, day] = key.split('-').map(Number)

    expect(date.getFullYear()).toBe(year)
    expect(date.getMonth()).toBe(month - 1)
    expect(date.getDate()).toBe(day)
    expect(dateKey(date)).toBe(key)
  })

  it('usa os componentes locais nos extremos do dia', () => {
    expect(dateKey(new Date(2026, 0, 1, 0, 0, 0)))
      .toBe('2026-01-01')
    expect(dateKey(new Date(2026, 11, 31, 23, 59, 59)))
      .toBe('2026-12-31')
  })
})

describe('navegação mensal', () => {
  it.each([
    ['2026-01-31', 1, '2026-02-01'],
    ['2024-02-29', 1, '2024-03-01'],
    ['2026-03-31', -1, '2026-02-01'],
    ['2025-12-31', 1, '2026-01-01'],
    ['2026-01-01', -1, '2025-12-01'],
    ['2026-05-28', 0, '2026-05-01'],
    ['2025-12-15', 14, '2027-02-01'],
    ['2026-02-15', -14, '2024-12-01'],
  ] as const)('%s com deslocamento %i resulta em %s',
    (key, delta, expected) => {
      expect(nextMonth(key, delta)).toBe(expected)
    },
  )
})

describe('grade mensal de domingo a sábado', () => {
  it.each([
    ['2026-02-15', 28, 0, 0],
    ['2024-02-29', 29, 4, 2],
    ['2026-04-30', 30, 3, 2],
    ['2026-08-31', 31, 6, 5],
    ['2025-12-15', 31, 1, 3],
    ['2026-01-01', 31, 4, 0],
  ] as const)('%s contém todos os dias e somente as lacunas necessárias',
    (key, count, leading, trailing) => {
      const days = monthDays(key)
      const prefix = key.slice(0, 7)
      const expected = Array.from(
        { length: count },
        (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`,
      )

      expect(days.length % 7).toBe(0)
      expect(days).toEqual([
        ...Array(leading).fill(null),
        ...expected,
        ...Array(trailing).fill(null),
      ])
    },
  )
})

describe('comparação de compromissos', () => {
  const base = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Reunião fictícia',
    event_date: '2026-02-01',
    event_time: '09:15:00' as string | null,
    description: 'Planejamento',
    completed: false,
  }

  it('reconhece cópias equivalentes', () => {
    expect(sameCommitment(base, { ...base })).toBe(true)
  })

  it.each(['09:15', '09:15:01', '09:15:59'])(
    'ignora segundos em %s',
    event_time => {
      const other = { ...base, event_time }
      expect(sameCommitment(base, other)).toBe(true)
      expect(sameCommitment(other, base)).toBe(true)
    },
  )

  it('considera dois horários ausentes equivalentes', () => {
    const untimed = { ...base, event_time: null }
    expect(sameCommitment(untimed, { ...untimed })).toBe(true)
  })

  it.each([
    { title: 'Outro compromisso' },
    { event_date: '2026-02-02' },
    { event_time: '09:16:00' },
    { event_time: '10:15:00' },
    { event_time: null },
    { description: 'Outra descrição' },
    { completed: true },
  ])('detecta alteração em %o', change => {
    const other = { ...base, ...change }
    expect(sameCommitment(base, other)).toBe(false)
    expect(sameCommitment(other, base)).toBe(false)
  })
})

