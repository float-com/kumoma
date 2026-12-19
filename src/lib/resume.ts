import type { Experience } from '../config/resume'
import type { Project } from '../config/projects'

// 配置错误在构建时显式暴露，简历上不发布猜测的作品地址。
export function experienceLinks(item: Experience, projects: Project[]) {
  const project = projects.find(({ slug }) => slug === item.projectSlug)
  if (item.projectSlug && !project) throw new Error('简历关联了未知作品 ' + item.projectSlug)
  return {
    project,
    detail: project ? '/works/' + project.slug + '/' : undefined,
    demo: item.demoUrl || project?.url,
    source: item.sourceUrl || project?.sourceUrl,
  }
}

export function resumePdf(value: string) {
  const path = value.trim()
  if (!path) return undefined
  if (
    !/^\/[\p{L}\p{N}_. /-]+\.pdf$/iu.test(path) ||
    path
      .slice(1)
      .split('/')
      .some((part) => !part.trim() || /^\.\.?$/.test(part.trim()))
  )
    throw new Error('请为简历 PDF 设置站内路径，如 /files/resume.pdf')
  return path
}
