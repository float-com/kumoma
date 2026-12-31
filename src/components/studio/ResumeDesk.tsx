import { useState, type ReactNode } from 'react'
import { ChevronDown, FileText, Trash2 } from 'lucide-react'
import { skillLevels } from '../../config/resume'
import { isPersonal } from '../../config/mode'
import { validArticleUrl } from '../../lib/articles'
import type { Media } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { mergeWorks, resumeTools, workTitle, type ResumeData, type WorksData } from '../../lib/showcase'
import { Field, ListField, PictureField, Rows, UploadField, urlIssue } from './SettingsFields'
import type { Transfer } from './useSiteSettings'
import { fileSize } from './mediaUpload'

type Props = {
  value: ResumeData
  edit: (next: ResumeData) => void
  transfer: Transfer
  token: string
}

const noAttachment = isPersonal
  ? { note: '暂无附件', hint: '未上传附件时，访客仍可打印在线简历。' }
  : resumeTools().sample
    ? { note: '内置示例 PDF', hint: '访客将下载内置示例 PDF。发布个人简历时请上传匹配的 PDF。' }
    : { note: '静态自定义 PDF', hint: '访客将下载静态配置指定的 PDF。' }

function Card({
  title,
  children,
  number,
  note,
}: {
  title: string
  children: ReactNode
  number: number
  note?: string
}) {
  return (
    <details className="panel settings-card" open={number <= 2}>
      <summary>
        <span className="mono">0{number}</span>
        <h3>{title}</h3>
        <small>{note}</small>
        <ChevronDown size={17} />
      </summary>
      <div className="desk-fields">{children}</div>
    </details>
  )
}

function Attachment({
  token,
  url,
  upload,
  set,
}: {
  token: string
  url: string
  upload: Transfer
  set: (value: string) => void
}) {
  const [recent, setRecent] = useState<Media>()
  const valid = validArticleUrl(url) && !/^http:/i.test(url) && /\.pdf$/i.test(url.split(/[?#]/, 1)[0])
  // 只按图床文件标识找回附件名和大小，外部直链及其查询参数不参与搜索。
  const key = valid && /\/([a-f0-9]{32}\.pdf)$/i.exec(url)?.[1]
  const query = key && recent?.url !== url ? '/api/studio/media?limit=1&q=' + key : ''
  const { data } = useRemote<Media[]>(query, token)
  const file = recent?.url === url ? recent : data?.find((m) => m.url === url)
  return (
    <>
      <UploadField
        name="pdf_url"
        transfer={upload}
        kind="pdf"
        label={url ? '替换 PDF' : '上传 PDF'}
        hint="拖入或点击选择 · PDF 最大 10 MB"
        receive={([media]) => {
          setRecent(media)
          set(media.url)
        }}
      />
      <Field
        name="pdf_url"
        label="PDF 地址"
        placeholder={isPersonal ? '留空时隐藏 PDF 下载按钮' : '留空时使用静态配置或内置示例 PDF'}
        value={url}
        issue={url && !valid ? '请填写站内或 HTTPS 下的 PDF 直链。' : ''}
        onChange={set}
      />
      {valid && (
        <div className="desk-attachment desk-wide">
          <a className="more" href={url} target="_blank" rel="noopener noreferrer">
            <FileText size={18} />
            {file?.filename || url.split(/[?#]/)[0].split('/').at(-1)}
          </a>
          {file && <small>{fileSize(file.size_bytes)}</small>}
          <button
            type="button"
            className="more"
            onClick={() => {
              const prompt = isPersonal
                ? '确认移除简历附件？保存后将隐藏下载按钮，原文件仍留在图床。'
                : '确认移除简历附件？保存后将使用静态配置或内置示例 PDF，原文件仍留在图床。'
              if (confirm(prompt)) set('')
            }}
          >
            <Trash2 size={15} />
            移除 PDF
          </button>
        </div>
      )}
      <p className="desk-hint desk-wide">
        {url ? '请确认附件已脱敏。' : noAttachment.hint} 在线编辑不会重写 PDF。跨域文件需允许本站读取。
      </p>
    </>
  )
}

export default function ResumeDesk({ value, edit, transfer, token }: Props) {
  const patch = (changes: Partial<ResumeData>) => edit({ ...value, ...changes })
  const works = useRemote<WorksData>('/api/works')
  const choices = mergeWorks(works.data)
  const { meta } = value
  return (
    <>
      <Card title="个人名片" number={1}>
        <Field
          name="name"
          label="姓名"
          value={value.name}
          required
          max={80}
          onChange={(name) => patch({ name })}
        />
        <Field
          name="headline"
          label="求职方向"
          value={value.headline}
          max={160}
          onChange={(headline) => patch({ headline })}
        />
        <Field
          name="intro"
          label="个人简介"
          value={value.intro}
          max={2000}
          multiline
          onChange={(intro) => patch({ intro })}
        />
        <Field
          name="meta.location"
          label="所在地"
          value={meta.location}
          max={100}
          onChange={(location) => patch({ meta: { ...meta, location } })}
        />
        <Field
          name="meta.status"
          label="当前状态"
          value={meta.status}
          max={100}
          onChange={(status) => patch({ meta: { ...meta, status } })}
        />
        <Field
          name="meta.email"
          type="email"
          label="公开邮箱"
          value={meta.email}
          max={254}
          onChange={(email) => patch({ meta: { ...meta, email } })}
        />
        <Field
          name="meta.github"
          label="GitHub 地址"
          value={meta.github}
          issue={urlIssue(meta.github)}
          onChange={(github) => patch({ meta: { ...meta, github } })}
        />
      </Card>
      <Card title="原版 PDF 附件" number={2} note={value.pdf_url ? '已上传自定义 PDF' : noAttachment.note}>
        <Attachment url={value.pdf_url} token={token} upload={transfer} set={(pdf_url) => patch({ pdf_url })} />
      </Card>
      <Card title="教育背景" number={3} note={value.education.length + ' 项'}>
        <Rows
          title="教育经历"
          limit={15}
          items={value.education}
          change={(education) => patch({ education })}
          empty={{ school: '', degree: '', period: '', focus: '' }}
        >
          {(row, i, change) => (
            <>
              <Field
                name={'education.' + i + '.school'}
                label="学校"
                required
                max={120}
                value={row.school}
                onChange={(school) => change({ ...row, school })}
              />
              <Field
                name={'education.' + i + '.degree'}
                label="学历与专业"
                max={120}
                value={row.degree}
                onChange={(degree) => change({ ...row, degree })}
              />
              <Field
                name={'education.' + i + '.period'}
                label="就读时间"
                max={60}
                value={row.period}
                onChange={(period) => change({ ...row, period })}
              />
              <Field
                name={'education.' + i + '.focus'}
                label="主修课程"
                max={500}
                value={row.focus}
                onChange={(focus) => change({ ...row, focus })}
              />
            </>
          )}
        </Rows>
      </Card>
      <Card title="竞赛与荣誉" number={4} note={value.awards.length + ' 项'}>
        <p className="desk-hint desk-wide">
          证书图片会公开展示，上传前请遮盖证件号、学号、证书编号、二维码和其他隐私信息。
        </p>
        <Rows
          title="荣誉"
          limit={40}
          items={value.awards}
          change={(awards) => patch({ awards })}
          empty={{ title: '', year: '', result: '', tone: 'gold' }}
        >
          {(row, i, change) => (
            <>
              <Field
                name={'awards.' + i + '.title'}
                label="荣誉名称"
                required
                max={120}
                value={row.title}
                onChange={(title) => change({ ...row, title })}
              />
              <Field
                name={'awards.' + i + '.result'}
                label="奖项"
                max={120}
                value={row.result}
                onChange={(result) => change({ ...row, result })}
              />
              <Field
                name={'awards.' + i + '.year'}
                label="年份"
                max={32}
                value={row.year}
                onChange={(year) => change({ ...row, year })}
              />
              <label>
                徽章色调
                <select
                  name={'awards.' + i + '.tone'}
                  value={row.tone}
                  onChange={(e) => change({ ...row, tone: e.target.value as typeof row.tone })}
                >
                  <option value="gold">暖金</option>
                  <option value="sage">鼠尾草绿</option>
                </select>
              </label>
              <label>
                徽章图标
                <select
                  name={'awards.' + i + '.emblem'}
                  value={row.emblem || ''}
                  onChange={(e) => change({ ...row, emblem: (e.target.value || null) as typeof row.emblem })}
                >
                  <option value="">自动</option>
                  <option value="medal">奖牌</option>
                  <option value="trophy">奖杯</option>
                  <option value="game">游戏</option>
                </select>
              </label>
              <PictureField
                name={'awards.' + i + '.certificate_image'}
                label="证书图"
                transfer={transfer}
                value={row.certificate_image}
                onChange={(certificate_image) => change({ ...row, certificate_image })}
              />
            </>
          )}
        </Rows>
      </Card>
      <Card title="核心技能分组" number={5} note={value.skill_groups.length + ' 组'}>
        <Rows
          title="技能分组"
          limit={20}
          items={value.skill_groups}
          change={(skill_groups) => patch({ skill_groups })}
          empty={{ title: '', skills: [] }}
        >
          {(row, i, change) => (
            <>
              <Field
                name={'skill_groups.' + i + '.title'}
                label="技能分组名称"
                wide
                required
                max={80}
                value={row.title}
                onChange={(title) => change({ ...row, title })}
              />
              <Rows<(typeof row.skills)[number]>
                title="技能"
                limit={30}
                items={row.skills}
                change={(skills) => change({ ...row, skills })}
                empty={{ name: '', level: '熟悉' }}
              >
                {(skill, j, update) => (
                  <>
                    <Field
                      name={'skill_groups.' + i + '.skills.' + j + '.name'}
                      label="技能名称"
                      required
                      max={80}
                      value={skill.name}
                      onChange={(name) => update({ ...skill, name })}
                    />
                    <label>
                      熟练程度
                      <select
                        name={'skill_groups.' + i + '.skills.' + j + '.level'}
                        value={skill.level}
                        onChange={(e) => update({ ...skill, level: e.target.value as typeof skill.level })}
                      >
                        {skillLevels.map((level) => (
                          <option key={level}>{level}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </Rows>
            </>
          )}
        </Rows>
      </Card>
      <Card title="代表项目经历与开发足迹" number={6} note={value.experiences.length + ' 个项目'}>
        {works.error && (
          <p className="desk-hint desk-wide">
            在线作品暂时无法读取，原关联仍保留。
            <button type="button" className="more" onClick={works.reload}>
              重试
            </button>
          </p>
        )}
        <Rows
          title="项目经历"
          limit={20}
          items={value.experiences}
          change={(experiences) => patch({ experiences })}
          empty={{ title: '', role: '', period: '', stack: [], summary: '', highlights: [] }}
        >
          {(row, i, change) => (
            <>
              <Field
                name={'experiences.' + i + '.title'}
                label="项目名称"
                required
                max={120}
                value={row.title}
                onChange={(title) => change({ ...row, title })}
              />
              <label>
                关联作品
                <select
                  name={'experiences.' + i + '.project_slug'}
                  value={row.project_slug || ''}
                  onChange={(e) => change({ ...row, project_slug: e.target.value })}
                >
                  <option value="">无关联</option>
                  {row.project_slug && !choices.some((w) => w.slug === row.project_slug) && (
                    <option value={row.project_slug}>{row.project_slug}（暂不可见）</option>
                  )}
                  {choices.map((w) => (
                    <option key={w.slug} value={w.slug}>
                      {workTitle(w)}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                name={'experiences.' + i + '.role'}
                label="职责"
                max={80}
                value={row.role}
                onChange={(role) => change({ ...row, role })}
              />
              <Field
                name={'experiences.' + i + '.period'}
                label="开发时间"
                max={60}
                value={row.period}
                onChange={(period) => change({ ...row, period })}
              />
              <ListField
                name={'experiences.' + i + '.stack'}
                wide
                label="技术栈"
                value={row.stack}
                onChange={(stack) => change({ ...row, stack })}
              />
              <Field
                name={'experiences.' + i + '.summary'}
                label="项目简介"
                multiline
                max={1000}
                value={row.summary}
                onChange={(summary) => change({ ...row, summary })}
              />
              <ListField
                name={'experiences.' + i + '.highlights'}
                label="成果与亮点"
                multiline
                value={row.highlights}
                onChange={(highlights) => change({ ...row, highlights })}
              />
              <Field
                name={'experiences.' + i + '.demo_url'}
                label="演示地址"
                value={row.demo_url}
                issue={urlIssue(row.demo_url)}
                onChange={(demo_url) => change({ ...row, demo_url })}
              />
              <Field
                name={'experiences.' + i + '.source_url'}
                label="源码地址"
                value={row.source_url}
                issue={urlIssue(row.source_url)}
                onChange={(source_url) => change({ ...row, source_url })}
              />
            </>
          )}
        </Rows>
        <Rows
          title="开发足迹"
          limit={40}
          items={value.timeline}
          change={(timeline) => patch({ timeline })}
          empty={{ year: '', event: '' }}
        >
          {(row, i, change) => (
            <>
              <Field
                name={'timeline.' + i + '.year'}
                label="年份"
                max={32}
                required
                value={row.year}
                onChange={(year) => change({ ...row, year })}
              />
              <Field
                name={'timeline.' + i + '.event'}
                label="事件"
                max={500}
                required
                value={row.event}
                onChange={(event) => change({ ...row, event })}
              />
            </>
          )}
        </Rows>
      </Card>
    </>
  )
}
