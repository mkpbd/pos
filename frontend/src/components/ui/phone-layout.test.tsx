import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Command, CommandInput, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

// R1: the shared pieces every back-office screen is built from must fit a 360 px phone.
describe('shared components on a phone', () => {
  it('keeps a dialog inside the screen and lets a tall one scroll', () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}><DialogTitle>Edit</DialogTitle></DialogContent>
      </Dialog>,
    )
    expect(screen.getByRole('dialog')).toHaveClass('max-w-[calc(100%-2rem)]', 'max-h-[calc(100dvh-2rem)]', 'overflow-y-auto')
  })

  it("lets a dialog's own height and overflow win", () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined} className="max-h-[90svh] overflow-hidden sm:max-w-2xl"><DialogTitle>Edit</DialogTitle></DialogContent>
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveClass('max-h-[90svh]', 'overflow-hidden', 'sm:max-w-2xl')
    expect(dialog).not.toHaveClass('max-h-[calc(100dvh-2rem)]', 'overflow-y-auto', 'sm:max-w-sm')
  })

  it('wraps every table in a sideways-scrolling box', () => {
    render(<Table aria-label="Lines"><TableBody><TableRow><TableCell>1</TableCell></TableRow></TableBody></Table>)
    expect(screen.getByRole('table', { name: 'Lines' }).parentElement).toHaveClass('w-full', 'overflow-x-auto')
  })

  it('scrolls a long tab row instead of widening the page, never clipping the first tab', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Status">
          {['a', 'b', 'c', 'd', 'e', 'f'].map((v) => <TabsTrigger key={v} value={v}>{v}</TabsTrigger>)}
        </TabsList>
      </Tabs>,
    )
    const list = screen.getByRole('tablist', { name: 'Status' })
    expect(list).toHaveClass('max-w-full', 'overflow-x-auto', 'overflow-y-hidden', 'justify-center-safe')
    expect(list).not.toHaveClass('justify-center')
    expect(list.parentElement).toHaveClass('max-w-full')
  })

  it('leaves the underline tab style unclipped', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList variant="line" aria-label="Panel"><TabsTrigger value="a">a</TabsTrigger></TabsList>
      </Tabs>,
    )
    expect(screen.getByRole('tablist', { name: 'Panel' })).not.toHaveClass('overflow-x-auto', 'overflow-y-hidden')
  })

  it('types at 16 px on phones so iOS does not zoom into the field', () => {
    render(
      <>
        <Input aria-label="Name" />
        <Command><CommandInput placeholder="Find" /><CommandList /></Command>
      </>,
    )
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveClass('text-base', 'md:text-sm')
    expect(screen.getByPlaceholderText('Find')).toHaveClass('text-base', 'md:text-sm')
  })
})
