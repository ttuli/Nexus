import { createApp } from 'vue'
import App from './App.vue'
import router from '@/src/router/router'
import Elementpuls from 'element-plus'
import 'element-plus/dist/index.css'
import './style/index.scss'

import { createPinia } from 'pinia'
import { initTheme } from '@/src/composables/useTheme'
import { initEmojiStyle } from '@/src/utils/emojiStyle'

const app = createApp(App)

initTheme()
initEmojiStyle()

app.use(router)
app.use(Elementpuls)
app.use(createPinia())
app.mount('#app')
