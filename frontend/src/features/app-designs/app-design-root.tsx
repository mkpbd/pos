import { useRef, type ReactNode } from 'react'
import { useLightGrounds } from './light-grounds'
import './app-design.css'

/** U1: around a drawn page design, live or on the canvas: the builder's styles in the admin's colours. */
export function AppDesignRoot({ sections, children }: { sections: readonly unknown[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLightGrounds(ref, sections)
  return (
    <div ref={ref} className="app-design">
      {children}
    </div>
  )
}
