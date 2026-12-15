export function createIntro(onStart: () => void): HTMLElement {
  const el = document.createElement('section')
  el.className = 'screen intro-screen'
  el.innerHTML = `
    <div class="intro">
      <p class="intro-kicker">时空折叠</p>
      <h1 class="brand">Era2048</h1>
      <p class="slogan">新块从底升起，左右只挪它，放手全体冲上。</p>
      <button class="btn" type="button" data-start>折叠时间</button>
    </div>
  `
  el.querySelector('[data-start]')!.addEventListener('click', () => onStart())
  return el
}
