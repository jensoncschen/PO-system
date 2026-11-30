import { createApp } from 'vue'
import { Quasar, QDialog, QCard, QCardSection, QCardActions } from 'quasar'
import 'quasar/dist/quasar.css'
import './style.css'
import App from '@app-entry'
import LineEntry from './LineEntry.vue'

const isLineEntry = location.pathname === '/line' || location.pathname.startsWith('/line/')
createApp(isLineEntry ? LineEntry : App).use(Quasar, { components: { QDialog, QCard, QCardSection, QCardActions } }).mount('#app')
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
