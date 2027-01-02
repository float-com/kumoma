import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  CodeXml,
  Copy,
  Download,
  FileUser,
  GitBranch,
  GraduationCap,
  Mail,
  MapPin,
  Play,
  Printer,
} from 'lucide-react'

import { useEffect, useRef, useState } from 'react'
import { useRemote } from '../lib/remote'
import { isDemo, isPersonal } from '../config/mode'
import { resume, skillLevels } from '../config/resume'
import { demoProps } from '../config/projects'
import { useLiveSetting } from '../lib/useLiveSetting'
import { resumeName, saveResume } from '../lib/saveResume'
import {
  defaultResume,
  mergeWorks,
  resumeTools,
  workTitle,
  type Snapshot,
  type ResumeData,
  type WorksData,
} from '../lib/showcase'
import { copyText, unlock, notify } from '../lib/feedback'
import { imageReferrerPolicy } from '../lib/mediaPolicy'
import PlayableConsoleModal from './works/PlayableConsoleModal'
import { Honors } from './bento/Honors'
import RemoteNotice from './layout/RemoteNotice'

const sections = [
  ['education', '教育背景'],
  ['honors', '竞赛与荣誉'],
  ['skills', '核心技能'],
  ['projects', '代表项目'],
  ['timeline', '开发足迹'],
]

const example = isDemo ? defaultResume() : undefined
const linkTarget = (url: string) => /^https?:\/\//i.test(url) ? '_blank' : undefined

export default function ResumeLive() {
  const remote = useLiveSetting<Snapshot<ResumeData>>('resume')
  const { data, error, reload, loading, setData, status } = remote
  const works = useRemote<WorksData>('/api/works')
  const [saving, setSaving] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    const opened = new Set<HTMLDetailsElement>()
    function before() {
      for (const details of document.querySelectorAll<HTMLDetailsElement>('.resume-project details:not([open])')) {
        opened.add(details)
        details.open = true
      }
    }
    function after() {
      for (const details of opened) details.open = false
      opened.clear()
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
      after()
    }
  }, [])
  const live = data?.configured ? data : undefined
  const profile = live ?? example
  // 刷新暂时失败仍可阅读上一次成功的资料。明确下架或权限变化时立即收起。
  const withdrawn = isPersonal && !!error && status !== undefined && status < 500
  useEffect(() => {
    if (withdrawn) setData(undefined)
  }, [withdrawn, setData])
  if (!profile || withdrawn) {
    return (
      <div className="resume-wrap">
        <section className="panel">
          <div className="section-head">
            <h1 className="resume-label"><FileUser size={15} />在线简历</h1>
            <a className="more" href="/about/">关于我<ArrowUpRight size={16} /></a>
          </div>
          <RemoteNotice remote={remote} label="在线简历">
            简历尚未发布，先去<a className="more" href="/works/">看看作品集 ↗</a>
          </RemoteNotice>
        </section>
      </div>
    )
  }
  const {
    name,
    headline,
    intro,
    meta,
    education,
    skill_groups: skillGroups,
    experiences,
    timeline,
    awards,
  } = profile
  const actions = resumeTools(live?.pdf_url)
  const pdf = actions.download
  // 跨源附件直接交给浏览器。CDN 没有开放 CORS 时也不会先创建一个空文件。
  const externalPdf = /^https?:\/\//i.test(pdf) && new URL(pdf).origin !== globalThis.location?.origin
  const filename = resumeName(name)
  async function download() {
    if (!pdf || loading || lock.current) return
    lock.current = true
    setSaving(true)
    try {
      const result = await saveResume(pdf, filename)
      if (result === 'saved') notify('简历已保存', 'note')
      if (result === 'downloaded') notify('已发起 PDF 下载', 'note')
    } catch {
      notify('无法保存 PDF', 'warning', '请重试或使用「打印简历」。')
    } finally {
      lock.current = false
      setSaving(false)
    }
  }
  const list = mergeWorks(works.data)
  const sample = isDemo && !live && resume.sample
  return (
    <div className="resume-wrap">
      <div className="resume-toolbar">
        <a className="more" href="/about/">
          <ArrowLeft size={16} />
          关于我
        </a>
        <div className="actions">
          {pdf && (
            <a
              className="btn primary cut"
              href={pdf}
              rel={externalPdf ? 'noopener' : 'noopener noreferrer'}
              target={externalPdf ? '_blank' : undefined}
              download={externalPdf ? undefined : filename}
              data-download-resume=""
              aria-disabled={!externalPdf && (loading || saving)}
              aria-busy={saving}
              title={externalPdf ? '由浏览器打开或下载 PDF' : isDemo && actions.sample ? '保存内置示例 PDF' : '保存 PDF 简历'}
              referrerPolicy={imageReferrerPolicy(pdf)}
              onClick={externalPdf ? undefined : (e) => {
                e.preventDefault()
                void download()
              }}
            >
              <Download size={16} />
              {externalPdf ? '打开 / 下载 PDF' : saving ? '正在保存…' : '保存 PDF'}
            </a>
          )}
          <button type="button" className="btn cut" data-print-resume="" onClick={() => window.print()}>
            <Printer size={16} />
            {actions.print}
          </button>
        </div>
        {error && (
          <small className="resume-print-hint" role="status">
            {live ? '刷新暂时失败，正在显示上次读取的简历。' : '在线简历暂时无法读取，当前展示示例资料。'}{' '}
            <button className="more" type="button" onClick={() => void reload()} disabled={loading}>
              {loading ? '读取中…' : '重新读取'}
            </button>
          </small>
        )}
        {isPersonal && works.error && experiences.some((entry) => entry.project_slug) && (
          <small className="resume-print-hint" role="status">
            关联作品暂时离线。{' '}
            <button className="more" type="button" onClick={works.reload} disabled={works.loading}>重试</button>
          </small>
        )}
      </div>
      <article className="resume-sheet" aria-labelledby="resume-name">
        <header className="resume-identity">
          <div>
            <div className="resume-label">
              <FileUser size={15} /> 在线简历 <span aria-hidden="true">// KUMOMA</span>
              {sample && <small>示例资料</small>}
            </div>
            <div className="resume-name">
              <h1 id="resume-name">{name}</h1>
              <img src="/images/placeholders/seal.svg" alt="" width="35" height="35" />
            </div>
            <p className="resume-role">{headline}</p>
            <p className="resume-intro">{intro}</p>
          </div>
          <address>
            <span>
              <MapPin size={16} />
              {meta.location}
            </span>
            <span>
              <GraduationCap size={16} />
              {meta.status}
            </span>
            {meta.github && (
              <a href={meta.github} target={linkTarget(meta.github)} rel="noopener noreferrer">
                <GitBranch size={16} />
                {meta.github.replace(/^https?:\/\//, '')}
                <ArrowUpRight size={14} />
              </a>
            )}
            {meta.email && (
              <span className="resume-contact">
                <a href={'mailto:' + meta.email} data-email="">
                  <Mail size={16} />
                  {meta.email}
                </a>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="复制邮箱"
                  title="复制邮箱"
                  data-copy-resume=""
                  onClick={async (e) => {
                    const link = e.currentTarget.previousElementSibling
                    if (link && (await copyText(meta.email, '邮箱', link))) unlock('signal')
                  }}
                >
                  <Copy size={15} />
                </button>
              </span>
            )}
          </address>
        </header>
        <nav className="resume-index" aria-label="简历目录">
          {sections.map(([id, title], index) => (
            <a key={id} href={'#' + id}>
              <span>0{index + 1}</span>
              {title}
            </a>
          ))}
        </nav>
        <div className="resume-content">
          <div className="resume-academics">
            <section id="education">
              <h2>
                <span>01</span>教育背景
              </h2>
              {education.map(({ school, period, degree, focus }, i) => (
                <div key={i} className="resume-school">
                  <span className="resume-period">{period}</span>
                  <h3>{school}</h3>
                  <b>{degree}</b>
                  <p>{focus}</p>
                </div>
              ))}
            </section>
            <section id="honors">
              <h2>
                <span>02</span>竞赛与荣誉
              </h2>
              <Honors awards={awards} sample={sample} />
            </section>
          </div>
          <section id="skills">
            <h2>
              <span>03</span>核心技能
            </h2>
            <div className="resume-skills">
              {skillGroups.map(({ title, skills }, i) => (
                <div key={i}>
                  <h3>{title}</h3>
                  <ul>
                    {skills.map((skill, j) => (
                      <li key={j}>
                        <span>{skill.name}</span>
                        <span className="skill-meter" aria-hidden="true">
                          {skillLevels.map((_, i) => (
                            <i key={i} className={i <= skillLevels.indexOf(skill.level) ? 'filled' : ''} />
                          ))}
                        </span>
                        <small>{skill.level}</small>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
          <section id="projects">
            <h2>
              <span>04</span>代表项目
            </h2>
            {experiences.map((item, i) => {
              const project = list.find((p) => p.slug === item.project_slug)
              const demo = item.demo_url || project?.url,
                source = item.source_url || project?.source_url,
                detail = project?.href
              return (
                <div key={i} className="resume-project">
                  <div className="resume-project-head">
                    <h3>{project?.kind === 'game' ? workTitle(project) : item.title}</h3>
                    <div className="resume-links">
                      {project?.playable && !item.demo_url ? (
                        <PlayableConsoleModal game={demoProps(project.playable)} />
                      ) : (
                        demo && (
                          <a className="btn cut" href={demo} target={linkTarget(demo)} rel="noopener noreferrer">
                            <Play size={13} fill="currentColor" />
                            在线体验
                          </a>
                        )
                      )}
                      {detail && (
                        <a href={detail}>
                          <ArrowUpRight size={15} />
                          看详情
                        </a>
                      )}
                      {source && (
                        <a href={source} target={linkTarget(source)} rel="noopener noreferrer">
                          <CodeXml size={15} />
                          源码
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="resume-stack">
                    <span className="resume-period">{item.period}</span>
                    <b>{item.role}</b>
                    <span>{item.stack.join(' / ')}</span>
                  </div>
                  <p>{item.summary}</p>
                  {item.highlights.length > 0 && (
                    <details>
                      <summary>
                        实现细节
                        <ChevronDown size={14} />
                      </summary>
                      <ul>
                        {item.highlights.map((line, j) => (
                          <li key={j}>{line}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )
            })}
          </section>
          <section id="timeline">
            <h2>
              <span>05</span>开发足迹
            </h2>
            <ol className="resume-timeline">
              {timeline.map(({ year, event }, i) => (
                <li key={i}>
                  <>
                    <time>{year}</time>
                    <p>{event}</p>
                  </>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </article>
    </div>
  )
}
