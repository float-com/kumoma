import { useRef, useState } from 'react'
import { ArrowLeft, Eye, EyeOff, PencilLine, Plus, Star } from 'lucide-react'
import { assets, categories } from '../../config/assets'
import { projects } from '../../config/projects'
import { isDemo, isPersonal } from '../../config/mode'
import { validSlug } from '../../lib/articles'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import {
  mergeAssets,
  mergeWorks,
  workCategory,
  workKinds,
  workTitle,
  type AssetItem,
  type AssetsData,
  type WorkItem,
  type WorksData,
} from '../../lib/showcase'
import { bilibiliPlayer, playableVideo } from '../../lib/video'
import {
  Field,
  ListField,
  PictureField,
  reorder,
  replaceAt,
  Rows,
  RowTools,
  UploadField,
  urlIssue,
} from './SettingsFields'
import type { Transfer } from './useSiteSettings'
import { fileSize } from './mediaUpload'

type Catalog = WorksData | AssetsData
type Props = {
  value: Catalog
  original?: WorksData
  edit: (next: Catalog) => void
  editor: number | null
  open: (index: number | null) => void
  transfer: Transfer
}
const newWork: WorkItem = {
  id: null,
  name: '',
  slug: '',
  kind: 'ai',
  kind_label: '',
  subtitle: '',
  summary: '',
  review: '',
  cover: '',
  screenshots: [],
  tags: [],
  frontend: [],
  backend: [],
  highlights: [],
  version: '',
  engine: '',
  url: '',
  source_url: '',
  download: '',
  video_url: '',
  bilibili_bvid: '',
  demo_credentials: null,
}
const newAsset: AssetItem = {
  id: '',
  name: '',
  category: categories[0],
  format: '',
  size: '',
  license: '仅展示',
  image: '',
  file: '',
}
const idOf = (item: AssetItem | WorkItem) => ('slug' in item ? item.slug : item.id)
const categoryOf = (item: AssetItem | WorkItem) => ('slug' in item ? workCategory(item) : item.category)
const batchSize = 24

function identityIssue(value: Catalog, index: number, key: string) {
  if (!key) return ''
  if (!validSlug(key)) return '请用汉字、小写字母或数字开头，可包含短横线、下划线，最多 96 字。'
  if ('featured_slug' in value && key === 'view') return 'view 为保留路径，请换一个标识。'
  if (value.items.some((entry, i) => i !== index && idOf(entry) === key)) return '该标识已被其他条目使用。'
  return ''
}

function WorkEditor({
  data,
  original,
  edit,
  index,
  transfer,
}: {
  data: WorksData
  original?: WorksData
  edit: (next: WorksData) => void
  index: number
  transfer: Transfer
}) {
  const work = data.items[index]
  const initial = useRef(work.slug)
  const previousSlug = original?.items.find((item) => item.id === work.id)?.slug ?? initial.current
  const demo = work.demo_credentials
  // 编辑过程中可能先清空 Slug，推荐位仍应跟随这条作品。
  const featured = useRef(!!work.slug && data.featured_slug === work.slug)
  const secondary = useRef(!!work.slug && data.secondary_slug === work.slug)
  // 逐字编辑时可能暂时撞到另一个推荐位，离开该标识后应恢复原先选择。
  const pins = useRef({ main: data.featured_slug, second: data.secondary_slug }).current
  const patch = (fields: Partial<WorkItem>) => {
    const next = { ...work, ...fields }
    const main = featured.current ? next.slug : pins.main
    const second = secondary.current ? next.slug : pins.second
    edit({
      ...data,
      items: replaceAt(data.items, index, next),
      featured_slug: secondary.current && main === next.slug ? '' : main,
      secondary_slug: featured.current && second === next.slug ? '' : second,
    })
  }
  return (
    <>
      <section className="panel settings-card">
        <h3>作品信息</h3>
        <div className="desk-fields">
          <Field
            name="name"
            label="作品名称"
            required
            max={80}
            value={work.name}
            onChange={(name) => patch({ name })}
          />
          <Field
            name="slug"
            label="网址标识 Slug"
            required
            max={96}
            value={work.slug}
            onChange={(slug) => patch({ slug })}
            placeholder="例如 ai-editor"
            issue={identityIssue(data, index, work.slug)}
          />
          {work.id && previousSlug !== work.slug && (
            <p className="desk-wide settings-message" role="status">
              修改标识将自动同步简历与站内文章关联，但外部已分享的旧网址会失效。
            </p>
          )}
          <label>
            作品分类
            <select name="kind" value={work.kind} onChange={(e) => patch({ kind: e.target.value })}>
              {Object.entries(workKinds).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Field
            name="kind_label"
            label="自定义分类名"
            max={20}
            required={work.kind === 'custom'}
            value={work.kind_label}
            placeholder="填写后优先展示"
            onChange={(kind_label) => patch({ kind_label })}
          />
          <Field
            name="subtitle"
            label="副标题"
            max={90}
            value={work.subtitle}
            onChange={(subtitle) => patch({ subtitle })}
          />
          <ListField name="tags" label="标签" value={work.tags} onChange={(tags) => patch({ tags })} />
          <Field
            name="summary"
            label="作品简介"
            max={1000}
            multiline
            value={work.summary}
            onChange={(summary) => patch({ summary })}
          />
          <PictureField
            transfer={transfer}
            name="cover"
            label="作品封面"
            required
            value={work.cover}
            onChange={(cover) => patch({ cover })}
          />
        </div>
      </section>
      <section className="panel settings-card">
        <h3>演示与访问</h3>
        <div className="desk-fields">
          <Field
            name="bilibili_bvid"
            label="B 站 BV 号"
            max={32}
            placeholder="BV…"
            value={work.bilibili_bvid}
            issue={
              work.bilibili_bvid && !bilibiliPlayer(work.bilibili_bvid) ? '请仅填写以 BV 开头的视频编号。' : ''
            }
            onChange={(bilibili_bvid) => patch({ bilibili_bvid })}
          />
          <Field
            name="video_url"
            label="实机视频地址"
            value={work.video_url}
            onChange={(video_url) => patch({ video_url })}
            issue={
              work.video_url && !playableVideo(work.video_url)
                ? '请使用 /uploads/、/videos/ 或 HTTPS 下的 MP4、WebM 直链。'
                : ''
            }
          />
          <div className="desk-wide">
            <UploadField
              name="video_url"
              kind="video"
              label="上传演示视频"
              transfer={transfer}
              hint="拖入或选择 MP4 / WebM · 本地上限 10 MB，COS 直传上限 30 MB"
              receive={([media]) => patch({ video_url: media.url })}
            />
          </div>
          <Field
            name="url"
            label="在线访问地址"
            value={work.url}
            issue={urlIssue(work.url)}
            onChange={(url) => patch({ url })}
          />
          <Field
            name="source_url"
            label="源码地址"
            value={work.source_url}
            issue={urlIssue(work.source_url)}
            onChange={(source_url) => patch({ source_url })}
          />
          <Field
            name="download"
            label="下载地址"
            wide
            value={work.download}
            issue={urlIssue(work.download)}
            onChange={(download) => patch({ download })}
          />
          <label className="desk-check desk-wide">
            <input
              type="checkbox"
              checked={!!demo}
              onChange={(e) =>
                patch({ demo_credentials: e.target.checked ? { username: '', password: '' } : null })
              }
            />
            展示公开演示账号 · 请勿使用真实账号或私人密码
          </label>
          {demo && (
            <>
              <Field
                name="demo_credentials.username"
                label="演示账号"
                max={100}
                required
                value={demo.username}
                onChange={(username) => patch({ demo_credentials: { ...demo, username } })}
              />
              <Field
                name="demo_credentials.password"
                label="演示密码（公开）"
                max={128}
                required
                value={demo.password}
                onChange={(password) => patch({ demo_credentials: { ...demo, password } })}
              />
            </>
          )}
        </div>
      </section>
      <section className="panel settings-card">
        <h3>画面截图 · {work.screenshots.length} / 30</h3>
        <UploadField
          transfer={transfer}
          name="screenshots"
          kind="image"
          label="批量上传截图"
          maxFiles={30 - work.screenshots.length}
          hint="可多选，按选择顺序加入。已有图片也可直接填写地址。"
          receive={(items) =>
            patch({ screenshots: [...work.screenshots, ...items.map((m) => ({ src: m.url, alt: '' }))] })
          }
        />
        <Rows
          title="截图"
          items={work.screenshots}
          limit={30}
          change={(screenshots) => patch({ screenshots })}
          empty={{ src: '', alt: '' }}
        >
          {(shot, i, change) => (
            <>
              <PictureField
                transfer={transfer}
                name={'screenshots.' + i + '.src'}
                label="截图"
                value={shot.src}
                required
                onChange={(src) => change({ ...shot, src })}
              />
              <Field
                name={'screenshots.' + i + '.alt'}
                label="画面说明"
                max={160}
                wide
                value={shot.alt}
                onChange={(alt) => change({ ...shot, alt })}
              />
            </>
          )}
        </Rows>
      </section>
      <section className="panel settings-card">
        <h3>技术栈与开发复盘</h3>
        <div className="desk-fields">
          <ListField
            name="frontend"
            label="前端技术栈"
            value={work.frontend}
            onChange={(frontend) => patch({ frontend })}
          />
          <ListField
            name="backend"
            label="后端技术栈"
            value={work.backend}
            onChange={(backend) => patch({ backend })}
          />
          <Field
            name="version"
            label="版本"
            max={40}
            value={work.version}
            onChange={(version) => patch({ version })}
          />
          <Field
            name="engine"
            label="引擎"
            max={80}
            value={work.engine}
            onChange={(engine) => patch({ engine })}
          />
          <Rows<[string, string]>
            title="技术亮点"
            limit={30}
            items={work.highlights}
            change={(highlights) => patch({ highlights })}
            empty={['', '']}
          >
            {([key, description], i, change) => (
              <>
                <Field
                  name={'highlights.' + i + '.title'}
                  label="亮点名称"
                  wide
                  required
                  max={80}
                  value={key}
                  onChange={(text) => change([text, description])}
                />
                <Field
                  name={'highlights.' + i + '.value'}
                  label="亮点说明"
                  multiline
                  required
                  max={1000}
                  value={description}
                  onChange={(text) => change([key, text])}
                />
              </>
            )}
          </Rows>
          <Field
            name="review"
            label="开发复盘"
            multiline
            max={5000}
            value={work.review}
            onChange={(review) => patch({ review })}
          />
        </div>
      </section>
    </>
  )
}

function AssetEditor({
  data,
  edit,
  index,
  transfer,
}: {
  data: AssetsData
  edit: (next: AssetsData) => void
  index: number
  transfer: Transfer
}) {
  const asset = data.items[index]
  const patch = (fields: Partial<AssetItem>) =>
    edit({ ...data, items: replaceAt(data.items, index, { ...asset, ...fields }) })
  return (
    <section className="panel settings-card">
      <h3>素材信息</h3>
      <div className="desk-fields">
        <Field
          name="name"
          label="素材名称"
          required
          max={80}
          value={asset.name}
          onChange={(name) => patch({ name })}
        />
        <Field
          name="id"
          label="素材 ID"
          required
          max={96}
          value={asset.id}
          onChange={(id) => patch({ id })}
          issue={identityIssue(data, index, asset.id)}
        />
        <Field
          name="category"
          label="分类"
          list="asset-categories"
          required
          max={32}
          value={asset.category}
          placeholder="选择或输入分类"
          onChange={(category) => patch({ category })}
        />
        <datalist id="asset-categories">
          {[...new Set([...categories, ...data.items.map((item) => item.category)])].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <label>
          使用许可
          <select
            name="license"
            value={asset.license}
            onChange={(e) => patch({ license: e.target.value as AssetItem['license'] })}
          >
            <option>仅展示</option>
            <option>免费下载</option>
          </select>
        </label>
        <PictureField
          transfer={transfer}
          name="image"
          label="预览图"
          value={asset.image}
          required
          onChange={(image) => patch({ image })}
        />
        <Field
          name="format"
          label="格式"
          max={40}
          value={asset.format}
          onChange={(format) => patch({ format })}
          placeholder="PNG / MP3"
        />
        <Field
          name="size"
          label="尺寸或时长"
          max={80}
          value={asset.size}
          onChange={(size) => patch({ size })}
          placeholder="例如 1024 × 1024 或 28 秒"
        />
        <Field
          name="file"
          label="下载或音频地址"
          value={asset.file}
          issue={urlIssue(asset.file)}
          onChange={(file) => patch({ file })}
          placeholder="留空时下载预览图"
        />
        <UploadField
          name="file"
          label="上传原图或音频"
          kind="attachment"
          transfer={transfer}
          hint="PNG、JPEG、WebP、GIF 或 MP3、M4A、WAV、OGG"
          receive={([media]) =>
            patch({
              file: media.url,
              format: media.filename.split('.').at(-1)?.toUpperCase() || '',
              size: asset.size || fileSize(media.size_bytes),
            })
          }
        />
        <p className="desk-hint desk-wide">
          下载文件保留原件，最大 10 MB。请先移除照片位置、作者等隐私元数据。禁止上传 SVG。
          “仅展示”只隐藏下载入口，文件地址仍会公开。
        </p>
      </div>
    </section>
  )
}

export default function CatalogDesk({ value, original, edit, transfer, editor, open }: Props) {
  const previous = useRef<Catalog | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [limit, setLimit] = useState(batchSize)
  const works = 'featured_slug' in value
  const name = works ? '作品' : '素材'
  const defaults = works
    ? projects.map((p) => ({ id: p.slug, name: p.name, image: p.cover }))
    : assets.map((a) => ({ id: a.id, name: a.name, image: a.image }))
  const hidden = works ? value.hidden_static_slugs : value.hidden_static_ids
  function show(index?: number) {
    previous.current = value
    if (index == null) {
      if ('featured_slug' in value) edit({ ...value, items: [...value.items, newWork] })
      else edit({ ...value, items: [...value.items, newAsset] })
    }
    open(index ?? value.items.length)
  }
  function toggle(id: string) {
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]
    if ('featured_slug' in value) {
      const gone = next.includes(id) && !value.items.some((w) => w.slug === id)
      edit({
        ...value,
        hidden_static_slugs: next,
        featured_slug: gone && value.featured_slug === id ? '' : value.featured_slug,
        secondary_slug: gone && value.secondary_slug === id ? '' : value.secondary_slug,
      })
    } else edit({ ...value, hidden_static_ids: next })
  }
  function remove(i: number) {
    if ('featured_slug' in value) {
      const { slug } = value.items[i]
      edit({
        ...value,
        items: value.items.filter((_, index) => index !== i),
        featured_slug: value.featured_slug === slug ? '' : value.featured_slug,
        secondary_slug: value.secondary_slug === slug ? '' : value.secondary_slug,
      })
    } else edit({ ...value, items: value.items.filter((_, index) => index !== i) })
  }

  if (editor != null && value.items[editor])
    return (
      <>
        <div className="desk-split">
          <button
            className="more"
            type="button"
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) open(null)
            }}
          >
            <ArrowLeft size={16} />
            保留修改并返回列表
          </button>
          <button
            className="more"
            type="button"
            onClick={() => {
              if (previous.current && confirm('确认放弃本次编辑？已上传文件保留在图床。')) {
                edit(previous.current)
                open(null)
              }
            }}
          >
            取消本次编辑
          </button>
        </div>
        {works ? (
          <WorkEditor key={value.items[editor].id ?? editor} data={value} original={original} edit={edit} index={editor} transfer={transfer} />
        ) : (
          <AssetEditor data={value} edit={edit} index={editor} transfer={transfer} />
        )}
      </>
    )

  const visible = works ? mergeWorks(value) : []
  const term = query.trim().toLowerCase()
  const groups = [...new Set(value.items.map(categoryOf))]
  const selected = groups.includes(category) ? category : ''
  const filtered = !!(term || selected)
  // 只裁剪显示行。编辑、移动、删除始终操作完整配置中的真实索引。
  const results = value.items.map((item, index) => ({ item, index })).filter(({ item }) => {
    const group = categoryOf(item)
    if (selected && group !== selected) return false
    return !term || [item.name, group, idOf(item), item.id, 'kind' in item ? item.kind : '']
      .join(' ').toLowerCase().includes(term)
  })
  return (
    <>
      {works && (
        <section className="panel settings-card">
          <h3>首页展示</h3>
          <div className="desk-fields">
            {(['featured_slug', 'secondary_slug'] as const).map((key) => (
              <label key={key}>
                {key === 'featured_slug' ? '主推作品 · ACT.03' : '第二推荐位 · SYS.02'}
                <select
                  name={key}
                  value={value[key]}
                  onChange={(e) => edit({ ...value, [key]: e.target.value })}
                >
                  <option value="">自动选择</option>
                  {visible.map((w) => {
                    const used = w.slug === value[key === 'featured_slug' ? 'secondary_slug' : 'featured_slug']
                    return (
                      <option key={w.slug} value={w.slug} disabled={used}>
                        {workTitle(w)}{used ? '（另一推荐位已选）' : ''}
                      </option>
                    )
                  })}
                </select>
              </label>
            ))}
          </div>
        </section>
      )}
      <section className="panel settings-card">
        <div className="desk-split">
          <h3>
            在线{name} · {value.items.length}
          </h3>
          <button
            type="button"
            className="btn outline"
            onClick={() => show()}
            disabled={value.items.length >= (works ? 60 : 200)}
          >
            <Plus size={16} />
            新增{name}
          </button>
        </div>
        <p className="desk-hint">
          {works
            ? '在线作品按排列顺序展示。'
            : '首页画廊展示前 4 项，共有 ' + mergeAssets(value, assets).length + ' 项可见素材。'}
          {isPersonal ? '保存后生效。' : '保存后生效，相同标识的在线条目优先显示。'}
        </p>
        {!!value.items.length && (
          <div className="desk-fields catalog-search">
            <input
              type="search"
              aria-label={'搜索' + name}
              placeholder="按名称、分类或标识搜索"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(batchSize)
              }}
            />
            <select
              aria-label={'筛选' + name + '分类'}
              value={selected}
              onChange={(e) => {
                setCategory(e.target.value)
                setLimit(batchSize)
              }}
            >
              <option value="">全部分类</option>
              {groups.map((group) => <option key={group} value={group}>{group}</option>)}
            </select>
          </div>
        )}
        {filtered && <p className="desk-hint" role="status">清空筛选后可调整顺序。</p>}
        {!results.length && !!value.items.length && <p className="desk-hint" role="status">未找到匹配的{name}。</p>}
        <div className="desk-collection">
          {results.slice(0, limit).map(({ item, index: i }) => (
            <article key={idOf(item)}>
              <img
                loading="lazy"
                alt=""
                src={'slug' in item ? item.cover : item.image}
                referrerPolicy={imageReferrerPolicy('slug' in item ? item.cover : item.image)}
              />
              <div>
                <strong>{item.name}</strong>
                <small>
                  {'slug' in item ? workCategory(item) : item.category} · {idOf(item)}
                </small>
              </div>
              <div className="settings-actions">
                {works && 'slug' in item && (
                  <button
                    type="button"
                    className="more"
                    aria-pressed={value.featured_slug === item.slug}
                    disabled={value.secondary_slug === item.slug}
                    title={value.secondary_slug === item.slug ? '第二推荐位已选此作品' : undefined}
                    onClick={() =>
                      edit({ ...value, featured_slug: value.featured_slug === item.slug ? '' : item.slug })
                    }
                  >
                    <Star size={15} />
                    {value.featured_slug === item.slug ? '取消主推' : '设为首页主推'}
                  </button>
                )}
                <button type="button" className="more" onClick={() => show(i)}>
                  <PencilLine size={15} />
                  编辑
                </button>
                <RowTools
                  label={item.name}
                  warning={works ? '该作品的简历和文章关联会同时解除，已分享的旧网址将失效。' : ''}
                  index={i}
                  count={value.items.length}
                  remove={() => remove(i)}
                  moveDisabled={filtered}
                  move={(by) => {
                    if (filtered) return
                    if (i + by === limit && limit < results.length) setLimit(limit + 1)
                    if (works) edit({ ...value, items: reorder(value.items, i, by) })
                    else edit({ ...value, items: reorder(value.items, i, by) })
                  }}
                />
              </div>
            </article>
          ))}
        </div>
        {results.length > limit && (
          <div className="desk-pagination">
            <button type="button" className="more" onClick={() => setLimit(limit + batchSize)}>
              加载更多（剩余 {results.length - limit} 项）
            </button>
            <button type="button" className="more" onClick={() => setLimit(results.length)}>展开全部</button>
          </div>
        )}
      </section>
      {isDemo && (
        <section className="panel settings-card">
          <h3>内置示例{name}</h3>
          <div className="desk-defaults">
            {defaults.map((p) => (
              <article key={p.id} data-hidden={hidden.includes(p.id)}>
                <img src={p.image} alt="" loading="lazy" referrerPolicy={imageReferrerPolicy(p.image)} />
                <strong>{p.name}</strong>
                <button type="button" className="more" onClick={() => toggle(p.id)}>
                  {hidden.includes(p.id) ? (
                    <>
                      <Eye size={15} />
                      恢复示例
                    </>
                  ) : (
                    <>
                      <EyeOff size={15} />
                      隐藏示例
                    </>
                  )}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
