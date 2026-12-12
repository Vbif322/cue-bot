/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Имя бота без «@» (BOT_USERNAME). */
  readonly LANDING_BOT_USERNAME: string;
  /** Адрес сайта игрока (PUBLIC_BASE_URL) без завершающего слэша. */
  readonly LANDING_APP_URL: string;
  /** Куда ведёт «Оставить заявку» (LANDING_CONTACT_URL); пусто — в бота. */
  readonly LANDING_CONTACT_URL: string;
  /** Адрес панели организатора (ADMIN_BASE_URL) без завершающего слэша. */
  readonly LANDING_ADMIN_URL: string;
}
