import { useEffect } from 'react'
import { KEYWORD_LIST } from './keywords'

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="dialog rulesBackdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rulesTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="rulesModal">
        <div className="rulesHeader">
          <h2 id="rulesTitle">规则说明</h2>
          <button className="rulesClose" onClick={onClose} aria-label="关闭规则说明">
            关闭
          </button>
        </div>
        <div className="rulesBody">
          <section className="rulesSection">
            <h3>游戏目标与十轮流程</h3>
            <p>
              每局共 10 轮。前 9 轮中，你每轮从窗外三只敌方随从中挑选一只挑战；第 10
              轮将迎战远处从 100/100 逐层更新至 1/1 的百层血骨傀儡。击败百层首领即可通关。
            </p>
          </section>

          <section className="rulesSection">
            <h3>编排顺序与出战次数</h3>
            <ul>
              <li>初始拥有 1/1 至 9/9 共 9 个血骨傀儡部件，每个部件各有 2 次普通出战机会（总计 18 次）。</li>
              <li>点击右下角牌堆展开部件，向上拖到桌面编排出战顺序，最后放上去的部件排在最上方并最先登场。</li>
              <li>确认出战时，入选名单内的每个部件各扣除 1 次出战机会，即使未实际登场也会消耗该次数。</li>
              <li>普通战斗中敌方全灭（包含同归于尽）后，可用击败的随从替换本次出战名单中的任意一个部件，新部件拥有 2 次出战机会，也可以放弃替换。</li>
              <li>若所有部件的剩余出战次数均耗尽，可直接跳过剩余普通轮次。第 10 轮最终决战全员解禁，自由编排且不消耗次数。</li>
            </ul>
          </section>

          <section className="rulesSection">
            <h3>堆叠登场与轮流攻击</h3>
            <ul>
              <li>双方各以编排首位开场，每侧战场最多同时容纳 3 只随从。</li>
              <li>开场双方首只登场后，先结算敌方战吼，再结算存活的己方随从战吼。</li>
              <li>此后每个攻击阶段比较双方在场随从数量，己方更多时由己方先攻，数量相等或敌方更多时由敌方先攻。</li>
              <li>每方各自按从左到右的顺序循环攻击，攻击目标从敌方当前合法随从中随机抽取，攻防双方同时造成伤害。</li>
            </ul>
          </section>

          <section className="rulesSection">
            <h3>死亡结算与复生分支</h3>
            <ul>
              <li>随从死亡后先离场腾出格子，再依次结算：傀儡更新 → 其他亡语 → 复生。</li>
              <li>新召唤的随从排在同侧最右端；若战场已有 3 只随从，当次召唤失败并触发「放不下」，不会补发。</li>
              <li>每只傀儡沿原编排独立更新。复生实例会保留原编排的后继关系，与已经更新出的分支各自独立向后更新。</li>
              <li>「上一个傀儡」「下一个傀儡」按确认出战时的原始序列查找；「相邻随从」「其他友方」按此刻战场站位判定。</li>
            </ul>
          </section>

          <section className="rulesSection">
            <h3>关键词一览</h3>
            <div className="rulesKeywords">
              {KEYWORD_LIST.map((item) => (
                <div className="rulesKwCard" key={item.name}>
                  <div className="kwName">{item.name}</div>
                  <div className="kwDesc">{item.desc}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
