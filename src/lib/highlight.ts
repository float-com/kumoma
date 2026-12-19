import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import rust from 'highlight.js/lib/languages/rust'
import typescript from 'highlight.js/lib/languages/typescript'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import json from 'highlight.js/lib/languages/json'
import yaml from 'highlight.js/lib/languages/yaml'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import nginx from 'highlight.js/lib/languages/nginx'
import ini from 'highlight.js/lib/languages/ini'

for (const [name, lang] of Object.entries({
  bash,
  rust,
  typescript,
  javascript,
  python,
  sql,
  json,
  yaml,
  css,
  xml,
  nginx,
  ini,
}))
  hljs.registerLanguage(name, lang)
export default hljs
