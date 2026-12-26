import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseSync } from 'vite'

/*
 * U5: what the pages mark for the page builder (components/common/page-part.tsx), read from the
 * source: a page's component is followed through the components it draws, with what it hands to
 * them, so a button given to `PageHeader` counts as one of the header. Nothing runs; both sides of
 * a condition count.
 */

type Node = { type: string; [key: string]: unknown }

export type Mark = {
  /** Null: `id={…}`, a list says it. */
  id: string | null
  kind: 'item' | 'input' | 'heading' | 'cell'
  /** The row it stands in; null when it stands by itself. */
  row: number | null
  /** In a `PageFields`: a design can give it more or less of the row. */
  sized: boolean
  /** It asks the design for its words, and for its help text (`'live'`: that one says something of the moment). */
  words: boolean
  help: boolean | 'live'
  /** The page asks for it (the star beside its label). */
  required: boolean
  file: string
}

type Source = { file: string; functions: Map<string, Node>; values: Map<string, Node>; imports: Map<string, { file: string; name: string }>; texts: string[] }
/** Something a component was given, or a variable of its own, with where it was written. */
type Given = { nodes: readonly Node[]; scope: Scope }
type Scope = { source: Source; given: ReadonlyMap<string, Given>; rest: ReadonlyMap<string, ReadonlyMap<string, Given>> }
type At = Scope & { part: string | null; row: number | null; sized: boolean; within: readonly Node[]; /** U5b: inside the window that is read. */ window: boolean }

const SRC = resolve(process.cwd(), 'src')
const sources = new Map<string, Source>()

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'
const list = (value: unknown): Node[] => (Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [])
const nodesIn = (node: Node): Node[] => Object.values(node).flatMap(list)
const isFunction = (node: Node | undefined) => node !== undefined && /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type)

/** `memo(function X …)`, `(… as Y)`: what is inside. */
function bare(node: Node | undefined): Node | undefined {
  if (!node) return undefined
  if (/^(ParenthesizedExpression|TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|ChainExpression)$/.test(node.type)) return bare(node.expression as Node)
  if (node.type === 'CallExpression') return list(node.arguments).find(isFunction)
  return node
}

function fileOf(from: string, by: string): string | undefined {
  if (!/^(@\/|\.)/.test(from)) return undefined
  const base = from.startsWith('@/') ? resolve(SRC, from.slice(2)) : resolve(dirname(by), from)
  return [`${base}.tsx`, `${base}.ts`, resolve(base, 'index.ts')].find((path) => existsSync(path))
}

function sourceOf(file: string): Source {
  const known = sources.get(file)
  if (known) return known
  const code = readFileSync(file, 'utf8')
  const source: Source = { file, functions: new Map(), values: new Map(), imports: new Map(), texts: [...code.matchAll(/'([a-z][a-z0-9_]*)'/g)].map((match) => match[1]!) }
  sources.set(file, source)
  for (const statement of list(parseSync(file, code).program.body as unknown)) {
    if (statement.type === 'ImportDeclaration') {
      const path = fileOf(String((statement.source as Node).value), file)
      if (path) for (const one of list(statement.specifiers)) source.imports.set(nameOf(one.local), { file: path, name: one.type === 'ImportSpecifier' ? nameOf(one.imported) : 'default' })
      continue
    }
    // `export { X } from './x'`
    if (statement.type === 'ExportNamedDeclaration' && isNode(statement.source)) {
      const path = fileOf(String(statement.source.value), file)
      if (path) for (const one of list(statement.specifiers)) source.imports.set(nameOf(one.exported), { file: path, name: nameOf(one.local) })
      continue
    }
    const declared = isNode(statement.declaration) ? statement.declaration : statement
    if (declared.type === 'FunctionDeclaration') {
      source.functions.set(statement.type === 'ExportDefaultDeclaration' ? 'default' : nameOf(declared.id), declared)
      if (isNode(declared.id)) source.functions.set(nameOf(declared.id), declared)
    }
    for (const one of declared.type === 'VariableDeclaration' ? list(declared.declarations) : []) {
      const loaded = lazily(one.init as Node, file)
      if (loaded) source.imports.set(nameOf(one.id), loaded)
      else if (isFunction(bare(one.init as Node))) source.functions.set(nameOf(one.id), bare(one.init as Node)!)
      else if (isNode(one.init)) source.values.set(nameOf(one.id), one.init)
    }
  }
  return source
}

const nameOf = (node: unknown): string => (isNode(node) ? String(node.name ?? node.value ?? '') : '')

/** `lazy(() => import('./panel').then((m) => ({ default: m.Panel })))` */
function lazily(node: Node | undefined, file: string): { file: string; name: string } | null {
  if (node?.type !== 'CallExpression' || nameOf(node.callee) !== 'lazy') return null
  let path: string | undefined
  let name = 'default'
  const visit = (inner: Node) => {
    if (inner.type === 'ImportExpression') path = fileOf(String((inner.source as Node).value), file)
    if (inner.type === 'Property' && nameOf(inner.key) === 'default' && (inner.value as Node).type === 'MemberExpression') name = nameOf((inner.value as Node).property)
    nodesIn(inner).forEach(visit)
  }
  visit(node)
  return path ? { file: path, name } : null
}

/** What a function gives back, each of its `return`s. */
function returnsOf(body: Node): Node[] {
  if (body.type !== 'BlockStatement') return [body]
  const found: Node[] = []
  const visit = (node: Node) => {
    if (isFunction(node)) return
    if (node.type === 'ReturnStatement') return void found.push(...list(node.argument))
    nodesIn(node).forEach(visit)
  }
  list(body.body).forEach(visit)
  return found
}

/** The scope inside a function: what it was given, and its own variables. */
function inside(node: Node, source: Source, given: ReadonlyMap<string, Given>, outer?: Scope): Scope {
  const names = new Map(outer?.given)
  const rest = new Map(outer?.rest)
  const [first] = list(node.params)
  const props = first?.type === 'AssignmentPattern' ? (first.left as Node) : first
  if (props?.type === 'Identifier') rest.set(nameOf(props), given)
  if (props?.type === 'ObjectPattern') {
    const taken = new Set<string>()
    for (const one of list(props.properties)) {
      if (one.type === 'RestElement') rest.set(nameOf(one.argument), new Map([...given].filter(([name]) => !taken.has(name))))
      else {
        taken.add(nameOf(one.key))
        const value = one.value as Node
        const local = nameOf(value.type === 'AssignmentPattern' ? value.left : value)
        const handed = given.get(nameOf(one.key))
        if (handed) names.set(local, handed)
        else names.delete(local)
      }
    }
  }
  const scope: Scope = { source, given: names, rest }
  const visit = (inner: Node) => {
    if (isFunction(inner)) return
    if (inner.type === 'VariableDeclarator' && isNode(inner.init) && isNode(inner.id) && inner.id.type === 'Identifier') names.set(nameOf(inner.id), { nodes: [inner.init], scope })
    if (inner.type === 'FunctionDeclaration') names.set(nameOf(inner.id), { nodes: [inner], scope })
    nodesIn(inner).forEach(visit)
  }
  for (const statement of list((node.body as Node).body)) {
    if (statement.type === 'FunctionDeclaration') names.set(nameOf(statement.id), { nodes: [statement], scope })
    else visit(statement)
  }
  return scope
}

/** A text an element was given: written there, or handed down by the component that draws this one. */
function textOf(value: Node | null | undefined, scope: Scope, depth = 0): string | null {
  const inner = value?.type === 'JSXExpressionContainer' ? (value.expression as Node) : value
  if (inner?.type === 'Literal' && typeof inner.value === 'string') return inner.value
  const handed = inner?.type === 'Identifier' && depth < 4 ? scope.given.get(nameOf(inner)) : undefined
  return handed?.nodes.length === 1 ? textOf(handed.nodes[0], handed.scope, depth + 1) : null
}

/** Whether what an element shows is the same whenever it shows, also when it was handed down. */
function isStandingText(node: Node | undefined, scope: Scope, depth = 0): boolean {
  const inner = node?.type === 'JSXExpressionContainer' ? (node.expression as Node) : node
  const handed = inner?.type === 'Identifier' && depth < 4 ? scope.given.get(nameOf(inner)) : undefined
  return handed ? handed.nodes.length === 1 && isStandingText(handed.nodes[0], handed.scope, depth + 1) : inner !== undefined && isStanding(inner)
}

/**
 * What a page marks: for each of its parts, in the order it draws them. `null`: outside of all parts.
 * U5b, `window`: what the window of that id marks (`<Dialog window="…">`, components/ui/dialog.tsx),
 * read from a component that draws it. A window is never read as a piece of the page that opens it.
 */
export function marksOf(file: string, component: string, window: string | null = null): Map<string | null, Mark[]> {
  const marks = new Map<string | null, Mark[]>()
  let rows = 0
  const counts = (at: At) => window === null || at.window
  const add = (at: At, mark: Omit<Mark, 'row' | 'sized' | 'file'>) => counts(at) && marks.set(at.part, [...(marks.get(at.part) ?? []), { ...mark, row: at.row, sized: at.sized, file: at.source.file }])

  /** What stands in another element of a row, or is drawn by a component in it, is not moved in that row. */
  const within = (at: At): At => ({ ...at, row: null, sized: false })
  const drawAll = (nodes: readonly Node[], at: At) => nodes.forEach((node) => draw(node, at))
  const drawGiven = (given: Given | undefined, at: At) => given && drawAll(given.nodes, { ...at, ...given.scope })

  function draw(node: Node | undefined, at: At): void {
    if (!node) return
    switch (node.type) {
      case 'JSXElement': return element(node, at)
      case 'JSXFragment': return drawAll(list(node.children), at)
      case 'JSXExpressionContainer': return draw(node.expression as Node, at)
      case 'ParenthesizedExpression': case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': case 'ChainExpression': return draw(node.expression as Node, at)
      case 'ConditionalExpression': return drawAll([node.consequent as Node, node.alternate as Node], at)
      case 'LogicalExpression': return drawAll(node.operator === '&&' ? [node.right as Node] : [node.left as Node, node.right as Node], at)
      case 'ArrayExpression': return drawAll(list(node.elements), at)
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': return drawAll(returnsOf(node.body as Node), { ...at, ...inside(node, at.source, new Map(), at) })
      case 'Identifier': return variable(nameOf(node), at)
      case 'MemberExpression': return drawGiven(at.rest.get(nameOf(node.object))?.get(nameOf(node.property)), at)
      case 'CallExpression': {
        // `rows.map((row) => <…>)`, `head(…)`, `createPortal(…)`
        const callee = node.callee as Node
        if (callee.type === 'Identifier') variable(nameOf(callee), at)
        if (callee.type === 'MemberExpression') draw(callee.object as Node, at)
        // `(() => { … })()`: what it gives back is drawn there.
        const called = callee.type === 'ParenthesizedExpression' ? (callee.expression as Node) : callee
        if (isFunction(called)) draw(called, at)
        return drawAll(list(node.arguments).filter((argument) => argument.type !== 'Identifier'), at)
      }
    }
  }

  function variable(name: string, at: At) {
    const given = at.given.get(name)
    const nodes = given?.nodes ?? list(at.source.functions.get(name) ?? at.source.values.get(name))
    const fresh = nodes.filter((node) => !at.within.includes(node))
    drawAll(fresh, { ...at, ...given?.scope, within: [...at.within, ...fresh] })
  }

  function element(node: Node, at: At) {
    const opening = node.openingElement as Node
    const name = nameOf(opening.name)
    const attributes = new Map<string, Node | null>()
    const given = new Map<string, Given>()
    const here: Scope = { source: at.source, given: at.given, rest: at.rest }
    for (const attribute of list(opening.attributes)) {
      if (attribute.type === 'JSXSpreadAttribute') {
        at.rest.get(nameOf(attribute.argument))?.forEach((value, key) => given.set(key, value))
        continue
      }
      const value = isNode(attribute.value) ? attribute.value : null
      attributes.set(nameOf(attribute.name), value)
      if (value) given.set(nameOf(attribute.name), { nodes: [value], scope: here })
    }
    const children = list(node.children).filter((child) => child.type !== 'JSXText')
    if (children.length > 0) given.set('children', { nodes: children, scope: here })
    const text = (attribute: string) => {
      const value = attributes.get(attribute)
      const inner = value?.type === 'JSXExpressionContainer' ? (value.expression as Node) : value
      return inner?.type === 'Literal' && typeof inner.value === 'string' ? inner.value : null
    }
    const content = (inner: At) => drawGiven(given.get('children'), inner)

    switch (name) {
      case 'PagePart': {
        if (!counts(at)) return content(at)
        const part = text('id')
        if (part !== null && !marks.has(part)) marks.set(part, [])
        return content({ ...at, part, row: null, sized: false })
      }
      // What a window shows is never a piece of the page's part it is drawn in (components/common/page-window.tsx).
      case 'DialogContent': case 'SheetContent': {
        if (window === null) return
        break
      }
      case 'Dialog': case 'Sheet': {
        // One opened from inside the window that is read (a picker of pictures) is another window: not its header, not its inputs.
        if (!attributes.has('window') && at.window) return
        if (!attributes.has('window')) break
        return window !== null && textOf(attributes.get('window'), at) === window ? content({ ...at, part: null, row: null, sized: false, window: true }) : undefined
      }
      // A window's header and footer are its parts of those names, its title and description items of the header.
      case 'DialogHeader': case 'SheetHeader': case 'DialogFooter': case 'SheetFooter': {
        if (window === null || !at.window) break
        const part = name.endsWith('Header') ? 'header' : 'footer'
        if (!marks.has(part)) marks.set(part, [])
        return content({ ...at, part, row: part === 'footer' ? ++rows : null, sized: false })
      }
      case 'DialogTitle': case 'SheetTitle': case 'DialogDescription': case 'SheetDescription': {
        if (window === null || !at.window) break
        add(at, { id: name.endsWith('Title') ? 'title' : 'description', kind: 'item', words: children.length === 1 && isStandingText(children[0], at), help: false, required: false })
        return
      }
      case 'PageItems': case 'InDesignOrder': return content({ ...at, row: ++rows, sized: false })
      case 'PageFields': return content({ ...at, row: at.sized ? at.row : ++rows, sized: true })
      case 'PageItem': {
        const asked = children.map((child) => bare(child.expression as Node | undefined)).find(isFunction)
        const parameters = list(asked?.params).length
        add(at, { id: text('id'), kind: 'item', words: parameters > 0, help: parameters > 1, required: false })
        return content({ ...at, row: null, sized: false })
      }
      case 'FormField': {
        if (attributes.has('name')) add(at, { id: text('name'), kind: 'input', words: true, help: isStanding(attributes.get('hint')) || 'live', required: attributes.has('required') })
        return content({ ...at, row: null, sized: false })
      }
      case 'TableHead': case 'TableCell': {
        if (attributes.has('column')) add(at, { id: text('column'), kind: name === 'TableHead' && text('scope') !== 'row' ? 'heading' : 'cell', words: true, help: false, required: false })
        return content({ ...at, row: null, sized: false })
      }
      case 'TableRow': return content({ ...at, row: ++rows, sized: false })
    }

    const found = /^[A-Z]/.test(name) ? componentOf(name, at.source) : null
    if (found && !/[\\/]components[\\/]ui[\\/]/.test(found.source.file) && !at.within.includes(found.node)) {
      const scope = inside(found.node, found.source, given)
      // A component that marks itself (`X.itemProp = 'name'`) stands in the row as the input it draws.
      const place = marksItself(name, found.source.file) ? at : within(at)
      return drawAll(returnsOf(found.node.body as Node), { ...place, ...scope, within: [...at.within, found.node] })
    }
    for (const one of given.values()) drawGiven(one, within(at))
  }

  const page = componentOf(component, sourceOf(file))
  if (!page) throw new Error(`${component} is not in ${file}`)
  drawAll(returnsOf(page.node.body as Node), { ...inside(page.node, page.source, new Map()), part: null, row: null, sized: false, within: [page.node], window: false })
  return marks
}

/** A help text that is the same whenever it shows: `t('…')`, or none. */
const selfMarked = new Map<string, boolean>()

/** Whether a component says which of its properties is its id for a design, as `PageItem` and `FormField` do. */
function marksItself(name: string, file: string): boolean {
  const key = `${file}#${name}`
  if (!selfMarked.has(key)) selfMarked.set(key, new RegExp(`^${name}\\.itemProp = '`, 'm').test(readFileSync(file, 'utf8')))
  return selfMarked.get(key)!
}

function isStanding(node: Node | null | undefined): boolean {
  if (!node) return true
  switch (node.type) {
    case 'JSXExpressionContainer': case 'ParenthesizedExpression': return isStanding(node.expression as Node)
    case 'ConditionalExpression': return isStanding(node.consequent as Node) && isStanding(node.alternate as Node)
    case 'LogicalExpression': return isStanding(node.right as Node)
    case 'CallExpression': return nameOf(node.callee) === 't' && list(node.arguments).length === 1 && list(node.arguments)[0]!.type === 'Literal'
    case 'Literal': return true
    default: return nameOf(node) === 'undefined'
  }
}

/** The function a name stands for in a file: its own, or the one of the file it comes from. */
function componentOf(name: string, source: Source): { source: Source; node: Node } | null {
  const node = source.functions.get(name)
  if (node) return { source, node }
  const from = source.imports.get(name)
  return from ? componentOf(from.name, sourceOf(from.file)) : null
}

/** The words in quotes in a file and in the lists beside it: what `id={card.id}` could be. */
export function textsOf(file: string): string[] {
  const { texts, imports } = sourceOf(file)
  return [...texts, ...[...new Set([...imports.values()].map((one) => one.file))].filter((path) => path.endsWith('.ts')).flatMap((path) => sourceOf(path).texts)]
}

/** The file and the component of each page, by its address, as app/routes.tsx has them. */
export function pagesByRoute(): Map<string, { file: string; component: string }> {
  const routes = readFileSync(resolve(SRC, 'app/routes.tsx'), 'utf8')
  const pages = new Map([...routes.matchAll(/(\w+): page\(\(\) => import\('@\/([^']+)'\), '(\w+)'\)/g)].map(([, key, file, component]) => [key, { file: resolve(SRC, `${file}.tsx`), component: component! }]))
  return new Map([...routes.matchAll(/'([^'\s]+)', pages\.(\w+)/g)].flatMap(([, path, key]) => (pages.has(key) ? [[`/${path}`, pages.get(key)!]] : [])))
}
