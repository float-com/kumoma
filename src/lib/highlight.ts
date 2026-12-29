import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import rust from 'highlight.js/lib/languages/rust'
import typescript from 'highlight.js/lib/languages/typescript'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import java from 'highlight.js/lib/languages/java'
import cpp from 'highlight.js/lib/languages/cpp'
import c from 'highlight.js/lib/languages/c'
import go from 'highlight.js/lib/languages/go'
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
  java,
  cpp,
  c,
  go,
  sql,
  json,
  yaml,
  css,
  xml,
  nginx,
  ini,
}))
  hljs.registerLanguage(name, lang)
hljs.registerAliases('c++', { languageName: 'cpp' })
hljs.registerAliases('shell', { languageName: 'bash' })
export default hljs
