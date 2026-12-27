import {
  Banknote, Briefcase, Bus, Coins, Gamepad2, HeartPulse, House, ShoppingBag, ShoppingBasket, Tag, Tv, Utensils, Zap,
} from 'lucide-vue-next'
import type { Component } from 'vue'
import type { Kind } from './types'

const byKeyword: [RegExp, Component][] = [
  [/salary|wage|pay/i, Banknote],
  [/freelance|client|business|work/i, Briefcase],
  [/hous|rent|mortgage|home/i, House],
  [/grocer|supermarket|food shop/i, ShoppingBasket],
  [/bill|utilit|energy|electric|gas|water|broadband/i, Zap],
  [/transport|travel|train|bus|fuel|car/i, Bus],
  [/eat|restaurant|dining|coffee|takeaway/i, Utensils],
  [/shop|cloth/i, ShoppingBag],
  [/health|pharm|doctor|gym|medical/i, HeartPulse],
  [/subscri|stream|tv/i, Tv],
  [/leisure|fun|entertain|game|hobby|cinema/i, Gamepad2],
]

/** Picks an icon from the category's name, so categories the user adds still get a sensible one. */
export function categoryIcon(name: string, kind: Kind): Component {
  return byKeyword.find(([pattern]) => pattern.test(name))?.[1] ?? (kind === 'income' ? Coins : Tag)
}
