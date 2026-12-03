import type { PlannedPriority } from '~/types/finance'

export interface PriorityMeta {
  key: PlannedPriority
  emoji: string
  label: string
  shortDesc: string
  reducesFreeCash: boolean
  badgeClass: string
  dotClass: string
}

export const PLANNED_PRIORITIES: PriorityMeta[] = [
  {
    key: 'critical',
    emoji: '🔴',
    label: 'Критичні',
    shortDesc: 'Обов\'язкові для життя й платежів',
    reducesFreeCash: true,
    badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    dotClass: 'bg-rose-500',
  },
  {
    key: 'very_important',
    emoji: '🟠',
    label: 'Дуже важливі',
    shortDesc: 'Подарунки, свята, здоров\'я, нагальне',
    reducesFreeCash: true,
    badgeClass: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
    dotClass: 'bg-orange-500',
  },
  {
    key: 'important',
    emoji: '🟡',
    label: 'Важливі',
    shortDesc: 'Догляд, навчання, базовий комфорт',
    reducesFreeCash: true,
    badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    dotClass: 'bg-amber-400',
  },
  {
    key: 'optional',
    emoji: '⚪',
    label: 'Необов\'язкові',
    shortDesc: 'Дозвілля, розваги — з вільного залишку',
    reducesFreeCash: false,
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300',
    dotClass: 'bg-slate-400',
  },
  {
    key: 'want',
    emoji: '💜',
    label: 'Хотілка',
    shortDesc: 'Речі з віш-ліста та «для душі» — в останню чергу',
    reducesFreeCash: false,
    badgeClass: 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
    dotClass: 'bg-purple-500',
  },
]

export function getPriorityMeta(key: PlannedPriority): PriorityMeta {
  return PLANNED_PRIORITIES.find(p => p.key === key) || PLANNED_PRIORITIES[2]
}
