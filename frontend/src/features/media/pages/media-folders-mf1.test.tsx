import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { MediaFolder, MediaItem } from '@/features/media/api'
import { MediaPicker } from '@/features/media/components/media-picker'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'

const EID = '0193a1b2-0000-7000-8000-0000000000e1'
const LOGOS = '0193a1b2-0000-7000-8000-0000000000e2'
const picture = (id: string, name: string, folder: string | null = null): MediaItem => ({
  id, url: `/storage/media/o-1/${id}.png`, srcset: '', width: 800, height: 800, alt: name, original_name: `${name}.png`,
  mime_type: 'image/png', size: 2048, created_at: null, folder_id: folder,
})
const hero = picture('m-1', 'hero', EID)
const logo = picture('m-2', 'logo')
const page = (total: number) => ({ pagination: { current_page: 1, per_page: 24, total, last_page: 1 } })
const folderList = (folders: MediaFolder[], unfiled = 1, total = 2) => ok(folders, { unfiled_count: unfiled, total_count: total })
const twoFolders: MediaFolder[] = [
  { id: EID, name: 'Eid sale', media_count: 1 },
  { id: LOGOS, name: 'Logos', media_count: 0 },
]

describe('media folders (MF1)', () => {
  it('lists folders with counts, opens one, and creates, renames and deletes folders', async () => {
    const user = userEvent.setup()
    const lists: (string | null)[] = []
    const posted: unknown[] = []
    let deleted = false
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['media.manage'] })),
      'GET /media/folders': () => folderList(deleted ? twoFolders.slice(1) : twoFolders),
      'GET /media': (_init, url) => {
        const folder = url.searchParams.get('folder')
        lists.push(folder)
        return folder === EID ? ok([hero], page(1)) : folder === LOGOS ? ok([], page(0)) : ok([hero, logo], page(2))
      },
      'POST /media/folders': (init) => {
        posted.push(JSON.parse(String(init.body)))
        return posted.length === 1 ? fail(409, 'MEDIA_FOLDER_EXISTS', 'A folder with this name already exists.') : { ...ok({ id: LOGOS, name: 'Banners', media_count: 0 }), status: 201 }
      },
      'PATCH /media/folders/0193a1b2-0000-7000-8000-0000000000e1': (init) => ok({ id: EID, name: JSON.parse(String(init.body)).name, media_count: 1 }),
      'DELETE /media/folders/0193a1b2-0000-7000-8000-0000000000e1': () => {
        deleted = true
        return { status: 204 }
      },
    })
    renderRoutes(routes, '/media')

    const nav = await screen.findByRole('navigation', { name: 'Folders' })
    expect(await within(nav).findByRole('button', { name: /Eid sale\s*1/ })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: /All images\s*2/ })).toHaveAttribute('aria-current', 'true')
    expect(within(nav).getByRole('button', { name: /Not in a folder\s*1/ })).toBeInTheDocument()

    // Open a folder: the list asks for it; an empty folder says how to fill it.
    await user.click(within(nav).getByRole('button', { name: /Eid sale/ }))
    await waitFor(() => expect(lists).toContain(EID))
    expect(await screen.findByRole('heading', { name: 'Eid sale' })).toBeInTheDocument()
    await user.click(within(nav).getByRole('button', { name: /Logos/ }))
    expect(await screen.findByText('No images in this folder')).toBeInTheDocument()
    await user.click(within(nav).getByRole('button', { name: /Not in a folder/ }))
    await waitFor(() => expect(lists).toContain('none'))

    // New folder: the server's "exists" shows under the name; then it works.
    await user.click(within(nav).getByRole('button', { name: 'New folder' }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Folder name'), 'Eid sale')
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }))
    expect(await within(dialog).findByText('A folder with this name already exists.')).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Folder name'))
    await user.type(within(dialog).getByLabelText('Folder name'), 'Banners')
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }))
    await waitFor(() => expect(posted).toEqual([{ name: 'Eid sale' }, { name: 'Banners' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // Rename and delete the open folder.
    await user.click(within(nav).getByRole('button', { name: /Eid sale/ }))
    await user.click(await screen.findByRole('button', { name: 'Rename' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Folder name')).toHaveValue('Eid sale')
    await user.clear(within(dialog).getByLabelText('Folder name'))
    await user.type(within(dialog).getByLabelText('Folder name'), 'Eid 2027')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Delete folder' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('The 1 image in it stays in the library, in no folder.')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Delete folder' }))
    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(within(nav).getByRole('button', { name: /All images/ })).toHaveAttribute('aria-current', 'true'))
  })

  it('moves selected images, or one image, to a folder and uploads into the open folder', async () => {
    const user = userEvent.setup()
    const moves: unknown[] = []
    const uploads: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['media.manage'] })),
      'GET /media/folders': folderList(twoFolders),
      'GET /media': ok([hero, logo], page(2)),
      'POST /media/move': (init) => {
        moves.push(JSON.parse(String(init.body)))
        return ok({ moved: 1 })
      },
      'POST /media': (init) => {
        uploads.push((init.body as FormData).get('folder_id') as string | null)
        return { ...ok(picture('m-3', 'new', LOGOS)), status: 201 }
      },
    })
    renderRoutes(routes, '/media')

    await user.click(await screen.findByRole('checkbox', { name: 'Select hero.png' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select logo.png' }))
    const bar = screen.getByRole('region', { name: '2 images selected' })
    await user.click(within(bar).getByRole('button', { name: 'Move to folder' }))
    let dialog = await screen.findByRole('dialog', { name: 'Move 2 images' })
    await user.selectOptions(within(dialog).getByLabelText('Folder'), 'Logos')
    await user.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(moves[0]).toEqual({ ids: ['m-1', 'm-2'], folder_id: LOGOS }))
    await waitFor(() => expect(screen.queryByRole('region', { name: /selected/ })).not.toBeInTheDocument())

    // One image: the default is a folder other than its own; "Not in a folder" sends null.
    await user.click(screen.getByRole('button', { name: 'Move hero.png to a folder' }))
    dialog = await screen.findByRole('dialog', { name: 'Move 1 image' })
    expect(within(dialog).getByLabelText('Folder')).toHaveValue(LOGOS)
    await user.selectOptions(within(dialog).getByLabelText('Folder'), 'Not in a folder')
    await user.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(moves[1]).toEqual({ ids: ['m-1'], folder_id: null }))

    // Upload while a folder is open files the picture there; under All images it is unfiled.
    const nav = screen.getByRole('navigation', { name: 'Folders' })
    await user.upload(screen.getByLabelText('Upload images'), new File(['x'], 'a.png', { type: 'image/png' }))
    await waitFor(() => expect(uploads).toEqual([null]))
    await user.click(within(nav).getByRole('button', { name: /Logos/ }))
    await screen.findByRole('heading', { name: 'Logos' })
    await user.upload(screen.getByLabelText('Upload images'), new File(['y'], 'b.png', { type: 'image/png' }))
    await waitFor(() => expect(uploads).toEqual([null, LOGOS]))
  })

  it('hides moving until the library has folders', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['media.manage'] })),
      'GET /media/folders': folderList([], 2, 2),
      'GET /media': ok([hero, logo], page(2)),
    })
    renderRoutes(routes, '/media')

    expect(await screen.findByText('hero.png')).toBeInTheDocument()
    await screen.findByRole('button', { name: /Not in a folder\s*2/ })
    expect(screen.queryByRole('checkbox', { name: 'Select hero.png' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move hero.png to a folder' })).not.toBeInTheDocument()
  })

  it('filters the picker by folder', async () => {
    const user = userEvent.setup()
    const lists: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.manage'] })),
      'GET /media/folders': folderList(twoFolders),
      'GET /media': (_init, url) => {
        lists.push(url.searchParams.get('folder'))
        return ok([hero], page(1))
      },
    })
    renderWithQuery(<MediaPicker open onOpenChange={() => {}} title="Choose a picture" selected={[]} onConfirm={() => {}} />)

    const filter = await screen.findByLabelText('Folder')
    await user.selectOptions(filter, 'Eid sale')
    await waitFor(() => expect(lists).toContain(EID))
    await user.selectOptions(filter, 'Not in a folder')
    await waitFor(() => expect(lists).toContain('none'))
  })
})
