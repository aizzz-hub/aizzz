// 无脚本时只展示文字，避免浏览器仍然请求整份目录的图片。
export function loadLogos(root: ParentNode) {
  for (const avatar of root.querySelectorAll<HTMLElement>('[data-logo]')) {
    const img = new Image()
    img.alt = ''
    img.loading = 'lazy'
    img.onload = () => {
      if (img.naturalWidth >= 2 * img.naturalHeight) img.classList.add('wordmark')
      img.classList.add('ready')
    }
    img.src = avatar.dataset.logo!
    avatar.append(img)
  }
}
