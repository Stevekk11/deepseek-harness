/** `sidebar` namespace dictionaries for shell controls and global panels. */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'panels.unpinTooltip': '从左侧栏取消固定',
  'panels.unpin': '从侧边栏取消固定{name}',
  'session.new': '新会话',
  'session.new.label': '新建会话',
  'toggle.open': '打开侧边栏',
  'toggle.collapse': '收起侧边栏',
  'panels.label': '全局面板',
  'navigation.label': '导航',
  'panels.more': '更多',
  'version.copied': '版本号复制成功',
  'credits.label': '余额',
  'credits.tooltip': '余额：{balance}（待结算：{pending}）· 点击刷新',
  'credits.unavailable': '无法读取余额 · 点击重试',
  'credits.topUp': '充值额度',
  'credits.refreshing': '正在刷新余额…',
} satisfies Record<string, string>

/** The sidebar namespace key union. */
export type SidebarKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'panels.unpinTooltip': 'Unpin from left sidebar',
  'panels.unpin': 'Unpin {name} from sidebar',
  'session.new': 'New Session',
  'session.new.label': 'New session',
  'toggle.open': 'Open sidebar',
  'toggle.collapse': 'Collapse sidebar',
  'panels.label': 'Global panels',
  'navigation.label': 'Navigation',
  'panels.more': 'More',
  'version.copied': 'Version copied',
  'credits.label': 'Credits',
  'credits.tooltip': 'Balance: {balance} (pending: {pending}) · Click to refresh',
  'credits.unavailable': 'Credits unavailable · Click to retry',
  'credits.topUp': 'Top up credits',
  'credits.refreshing': 'Refreshing credits…',
} satisfies Record<SidebarKey, string>

/** Japanese copy, checked against the English keys. */
export const ja = {
  'panels.unpinTooltip': '左サイドバーから固定解除',
  'panels.unpin': '{name}をサイドバーから固定解除',
  'session.new': '新規セッション',
  'session.new.label': '新規セッション',
  'toggle.open': 'サイドバーを開く',
  'toggle.collapse': 'サイドバーを折りたたむ',
  'panels.label': 'グローバルパネル',
  'navigation.label': 'ナビゲーション',
  'panels.more': 'その他',
  'version.copied': 'バージョンをコピーしました',
  'credits.label': '残高',
  'credits.tooltip': '残高：{balance}（未確定：{pending}）· クリックして更新',
  'credits.unavailable': '残高を取得できません · クリックして再試行',
  'credits.topUp': 'クレジットをチャージ',
  'credits.refreshing': '残高を更新中…',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'panels.unpinTooltip': 'Desanclar de la barra lateral izquierda',
  'panels.unpin': 'Desfijar {name} de la barra lateral',
  'session.new': 'Nueva sesión',
  'session.new.label': 'Nueva sesión',
  'toggle.open': 'Abrir barra lateral',
  'toggle.collapse': 'Contraer barra lateral',
  'panels.label': 'Paneles globales',
  'navigation.label': 'Navegación',
  'panels.more': 'Más',
  'version.copied': 'Versión copiada',
  'credits.label': 'Créditos',
  'credits.tooltip': 'Saldo: {balance} (pendiente: {pending}) · Clic para actualizar',
  'credits.unavailable': 'Créditos no disponibles · Clic para reintentar',
  'credits.topUp': 'Recargar créditos',
  'credits.refreshing': 'Actualizando créditos…',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'panels.unpinTooltip': "Retirer l'épingle de la barre latérale gauche",
  'panels.unpin': 'Désépingler {name} de la barre latérale',
  'session.new': 'Nouvelle séance',
  'session.new.label': 'Nouvelle séance',
  'toggle.open': 'Ouvrir la barre latérale',
  'toggle.collapse': 'Réduire la barre latérale',
  'panels.label': 'Panneaux globaux',
  'navigation.label': 'Navigation',
  'panels.more': 'Plus',
  'version.copied': 'Version copiée',
  'credits.label': 'Crédits',
  'credits.tooltip': 'Solde : {balance} (en attente : {pending}) · Cliquer pour actualiser',
  'credits.unavailable': 'Crédits indisponibles · Cliquer pour réessayer',
  'credits.topUp': 'Recharger des crédits',
  'credits.refreshing': 'Actualisation des crédits…',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'panels.unpinTooltip': 'Von der linken Seitenleiste lösen',
  'panels.unpin': '{name} von der Seitenleiste lösen',
  'session.new': 'Neue Sitzung',
  'session.new.label': 'Neue Sitzung',
  'toggle.open': 'Seitenleiste öffnen',
  'toggle.collapse': 'Seitenleiste einklappen',
  'panels.label': 'Globale Bereiche',
  'navigation.label': 'Navigation',
  'panels.more': 'Mehr',
  'version.copied': 'Version kopiert',
  'credits.label': 'Guthaben',
  'credits.tooltip': 'Guthaben: {balance} (ausstehend: {pending}) · Zum Aktualisieren klicken',
  'credits.unavailable': 'Guthaben nicht verfügbar · Zum Wiederholen klicken',
  'credits.topUp': 'Guthaben aufladen',
  'credits.refreshing': 'Guthaben wird aktualisiert…',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'panels.unpinTooltip': 'Открепить от левой боковой панели',
  'panels.unpin': 'Открепить от боковой панели: {name}',
  'session.new': 'Новая сессия',
  'session.new.label': 'Новая сессия',
  'toggle.open': 'Открыть боковую панель',
  'toggle.collapse': 'Свернуть боковую панель',
  'panels.label': 'Глобальные панели',
  'navigation.label': 'Навигация',
  'panels.more': 'Ещё',
  'version.copied': 'Версия скопирована',
  'credits.label': 'Баланс',
  'credits.tooltip': 'Баланс: {balance} (ожидает списания: {pending}) · Нажмите, чтобы обновить',
  'credits.unavailable': 'Баланс недоступен · Нажмите, чтобы повторить',
  'credits.topUp': 'Пополнить баланс',
  'credits.refreshing': 'Обновление баланса…',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'panels.unpinTooltip': 'Soltar da barra lateral esquerda',
  'panels.unpin': 'Desafixar {name} da barra lateral',
  'session.new': 'Nova sessão',
  'session.new.label': 'Nova sessão',
  'toggle.open': 'Abrir barra lateral',
  'toggle.collapse': 'Recolher barra lateral',
  'panels.label': 'Painéis globais',
  'navigation.label': 'Navegação',
  'panels.more': 'Mais',
  'version.copied': 'Versão copiada',
  'credits.label': 'Créditos',
  'credits.tooltip': 'Saldo: {balance} (pendente: {pending}) · Clique para atualizar',
  'credits.unavailable': 'Créditos indisponíveis · Clique para tentar novamente',
  'credits.topUp': 'Recarregar créditos',
  'credits.refreshing': 'Atualizando créditos…',
} satisfies Record<keyof typeof en, string>
