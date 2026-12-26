// Names correspond to the handoff manifest. The same keys drive packaging and drawing.
export const layers = {
  frameNeutral: 'minion-neutral.png',
  dragon: 'minion-dragon.png',
  textBg: 'minion-text.png',
  raceBg: 'minion-race.png',
  raBase: 'minion-ra-base.png',
  raCommon: 'minion-ra-common.png',
  raRare: 'minion-ra-rare.png',
  raEpic: 'minion-ra-epic.png',
  raLegendary: 'minion-ra-legendary.png',
  nameBg: 'minion-name.png',
  costIcon: 'cost.png',
  atkIcon: 'minion-atk.png',
  hpIcon: 'minion-hp.png',
} as const

export const fonts = [
  { file: 'ARLisuGB-Medium.woff2', family: 'AR LisuGB Medium', weight: '400' },
  { file: 'BlizzardGlobal.woff2', family: 'BlizzardGlobal', weight: '400' },
  { file: 'BlizzardGlobalBoldBlur-Regular.woff2', family: 'BlizzardGlobal', weight: '700' },
] as const
