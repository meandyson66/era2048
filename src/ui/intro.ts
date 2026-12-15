export function createIntro(onStart: () => void): HTMLElement {
  const el = document.createElement('section')
  el.className = 'screen intro-screen'
  el.innerHTML = `
    <div class="intro">
      <p class="intro-kicker">木头 · 石头 · 金属 · 钻石</p>
      <h1 class="brand">Era2048</h1>
      <p class="slogan">材质随数字进化。新块从底升起，左右只挪它，放手全体冲上。</p>
      <button class="btn" type="button" data-start>开始锻造</button>
    </div>
  `
  el.querySelector('[data-start]')!.addEventListener('click', () => onStart())
  return el
}
