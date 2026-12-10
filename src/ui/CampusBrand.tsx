import './campus-brand.css'

export function CampusMark({ onNavy = false }: { onNavy?: boolean }) {
  return <span className="campus-mark" data-on-navy={onNavy || undefined} aria-hidden="true">
    <img src="/brand/symbol-light.svg" width="32" height="32" alt="" />
    <img src="/brand/symbol-dark.svg" width="32" height="32" alt="" />
  </span>
}

export function CampusBrand({ onNavy = false }: { onNavy?: boolean }) {
  return <span className="campus-brand"><CampusMark onNavy={onNavy} />CampusLink</span>
}
