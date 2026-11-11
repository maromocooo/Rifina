import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scan, formatScan } from '../src/scan/index.mjs';
import { maskSource, matchClose, stringLiteralAt, stripJsComments } from '../src/scan/text.mjs';
import { normalizeRoute } from '../src/scan/android.mjs';
import { canonicalPath, extractLinks, jsxRoutes, objectRoutes } from '../src/scan/web.mjs';
import { colorsetHex } from '../src/scan/apple.mjs';
import { EXAMPLE, FIXTURES, tmp, write } from './helpers.mjs';

const fixture = (name) => scan(path.join(FIXTURES, name));
const keys = (result, likelihood) => result.candidates.filter((c) => c.likelihood === likelihood).map((c) => c.key).sort();
const cand = (result, key) => {
  const c = result.candidates.find((x) => x.key === key);
  assert.ok(c, `candidate ${key} exists`);
  return c;
};
/** "via target" strings for the transitions of one candidate (composition links left out). */
const links = (result, key) => cand(result, key).links.filter((l) => l.via !== 'embed').map((l) => `${l.via} ${l.to}`).sort();

// ---- source masking ---------------------------------------------------------------

test('maskSource blanks comments and string contents but keeps offsets', () => {
  const src = 'let a = "x { y" // TabView {\n/* nested /* block */ } */ let b = """\nmulti {\n"""\nlet c = #"raw "quoted" {"#';
  const masked = maskSource(src, 'swift');
  assert.equal(masked.length, src.length);
  assert.equal(masked.split('\n').length, src.split('\n').length);
  assert.ok(!masked.includes('{'), 'every brace was inside a string or comment');
  assert.ok(masked.includes('let a = "'));
  assert.ok(masked.includes('let c = #"'));
});

test('maskSource handles interpolation, character literals and raw strings', () => {
  const swift = maskSource('Text("a \\(items.map { $0 }.count) b") { }', 'swift');
  assert.equal((swift.match(/\{/g) ?? []).length, 1, 'only the trailing closure brace survives');
  const kotlin = maskSource("val c = '{'; val s = \"${list.map { it }}\"; fun f() { }", 'kotlin');
  assert.equal((kotlin.match(/\{/g) ?? []).length, 1);
  const dart = maskSource("final p = r'C:\\{x'; final s = 'a ${b.map((e) { return e; })}'; void f() { }", 'dart');
  assert.equal((dart.match(/\{/g) ?? []).length, 1);
});

test('matchClose and stringLiteralAt', () => {
  const src = 'f(a, (b), "c)") { x }';
  const masked = maskSource(src, 'swift');
  assert.equal(matchClose(masked, 1), 14);
  assert.equal(stringLiteralAt('Text("Hello")', maskSource('Text("Hello")', 'swift'), 5), 'Hello');
  assert.equal(stringLiteralAt('Text("Hi \\(name)")', maskSource('Text("Hi \\(name)")', 'swift'), 5), null, 'interpolated strings are not labels');
  assert.equal(stringLiteralAt('Text(title)', 'Text(title)', 5), null);
});

test('stripJsComments keeps URLs and strings', () => {
  const out = stripJsComments('const u = "https://example.com/a"; // gone\n/* gone */ const p = "/x";');
  assert.ok(out.includes('https://example.com/a'));
  assert.ok(out.includes('"/x"'));
  assert.ok(!out.includes('gone'));
});

// ---- SwiftUI ---------------------------------------------------------------------

test('SwiftUI: the bundled example', () => {
  const r = scan(EXAMPLE);
  assert.deepEqual(r.stacks.map((s) => s.id), ['swiftui']);
  assert.equal(r.entry, 'RootTabView');
  assert.equal(r.app.name, 'Tsundoku');
  assert.equal(r.app.device, 'ios');
  assert.equal(r.app.accent, '#c86f36');
  assert.equal(keys(r, 'high').length, 14);

  const root = cand(r, 'RootTabView');
  assert.equal(root.role, 'container');
  const tabs = root.links.filter((l) => l.via === 'tab');
  assert.deepEqual(tabs.map((l) => l.to), ['LibraryView', 'BacklogView', 'StatsView', 'SettingsView']);
  assert.deepEqual(tabs.map((l) => l.label), ['本棚', '積読', '統計', '設定']);

  assert.deepEqual(links(r, 'BookDetailView'), ['cover ReadingTimerView', 'sheet AddLogSheet', 'sheet NoteEditorSheet']);
  assert.equal(cand(r, 'BookDetailView').title, '本の詳細');
  assert.ok(r.hints.some((h) => /Widget/.test(h.label)), 'the widget extension is surfaced as a hint');
});

test('SwiftUI: value navigation, the Tab API, extensions, popovers, page-style TabView', () => {
  const r = fixture('swiftui-modern');
  assert.equal(r.entry, 'RootView');
  assert.equal(r.app.name, 'Trails', 'falls back to the App type name when no manifest names the app');

  const root = cand(r, 'RootView');
  assert.equal(root.role, 'container');
  assert.deepEqual(root.links.filter((l) => l.via === 'tab').map((l) => `${l.to}:${l.label}`), ['ExploreView:Explore', 'SavedView:Saved', 'ProfileView:Profile']);
  assert.ok(links(r, 'RootView').includes('cover WelcomeView'));

  assert.deepEqual(links(r, 'ExploreView'), [
    'popover TrailPreviewCard',
    'push EditProfileView',
    'push FullMapView', // declared in `extension ExploreView { … }`
    'push PhotoViewer',
    'push TrailDetailView', // navigationDestination(for:) with a switch
    'sheet FilterSheet',
  ]);
  assert.deepEqual(links(r, 'ProfileView'), ['push AboutView', 'push NotificationSettingsView']);
  assert.equal(cand(r, 'ProfileView').title, 'Profile', 'String(localized:) titles are read');
  assert.equal(cand(r, 'TrailDetailView').title, 'Trail', 'generic views are found');

  assert.equal(cand(r, 'WelcomeView').role, 'screen', 'a paged TabView is not a tab bar');
  assert.equal(cand(r, 'CameraView').likelihood, 'low', 'UIKit bridges are components');
  assert.equal(cand(r, 'TrailRow').likelihood, 'low');
  assert.ok(!r.candidates.some((c) => c.key === 'FakeView'), 'test targets and string/comment contents are ignored');
  assert.ok(r.hints.some((h) => h.label.includes('MapKit')));
});

test('SwiftUI: sign-in gates and hand-rolled tab bars at the app root', () => {
  const r = fixture('swiftui-gated');
  assert.equal(r.entry, 'ContentView');
  assert.equal(r.app.name, 'Notes');
  // both branches of the scene are roots; what the root view switches between are screens
  assert.deepEqual(keys(r, 'high'), ['ContentView', 'NotesList', 'SearchPane', 'SignInView']);
  assert.deepEqual(links(r, 'ContentView'), ['replace NotesList', 'replace SearchPane']);
  assert.match(cand(r, 'SignInView').reasons.join(' '), /app root/);
  // only the root swaps screens: a loading state deeper down is still a component
  for (const part of ['CustomTabBar', 'LoadingRow', 'ToastOverlay']) assert.equal(cand(r, part).likelihood, 'low', part);
});

test('UIKit: view controllers, push/present, root view controller', () => {
  const r = fixture('uikit');
  assert.deepEqual(r.stacks.map((s) => s.id), ['uikit']);
  assert.equal(r.entry, 'TaskListViewController');
  assert.deepEqual(keys(r, 'high'), ['TaskDetailViewController', 'TaskEditorViewController', 'TaskListViewController']);
  assert.deepEqual(links(r, 'TaskListViewController'), ['push TaskDetailViewController', 'sheet TaskEditorViewController']);
  assert.equal(cand(r, 'TaskEditorViewController').title, 'New task');
  assert.equal(r.app.name, 'Tasks');
  assert.ok(r.hints.some((h) => h.label.includes('camera')));
});

test('UIKit storyboards: scenes, segues, initial view controller; launch screens are skipped', () => {
  const r = fixture('uikit-storyboard');
  assert.equal(r.entry, 'EntryListViewController', 'the initial navigation controller is looked through');
  assert.deepEqual(keys(r, 'high'), ['ComposeViewController', 'EntryListViewController', 'EntryViewController', 'Settings']);
  assert.deepEqual(links(r, 'EntryListViewController'), ['push EntryViewController', 'sheet ComposeViewController', 'sheet Settings']);
  assert.equal(cand(r, 'EntryListViewController').title, 'Journal');
  assert.equal(cand(r, 'Settings').title, 'Settings');
  assert.ok(!r.candidates.some((c) => c.key.startsWith('LaunchScreen')), 'the launch screen is not a screen');
  assert.match(r.stacks[0].evidence.join(' '), /storyboard scenes/);
});

test('colorsetHex reads float, integer and hex components', () => {
  const set = (components) => JSON.stringify({ colors: [{ color: { components } }] });
  assert.equal(colorsetHex(set({ red: '0.784', green: '0.435', blue: '0.212' })), '#c86f36');
  assert.equal(colorsetHex(set({ red: '200', green: '111', blue: '54' })), '#c86f36');
  assert.equal(colorsetHex(set({ red: '0xC8', green: '0x6F', blue: '0x36' })), '#c86f36');
  assert.equal(colorsetHex('not json'), null);
});

// ---- Android ---------------------------------------------------------------------

test('Compose: navigation routes, tabs, sheets, dialogs, string resources', () => {
  const r = fixture('android-compose');
  assert.deepEqual(r.stacks.map((s) => s.id), ['compose', 'android-views']);
  assert.equal(r.entry, 'NoteListScreen');
  assert.equal(r.app.name, 'Field Notes');
  assert.equal(r.app.bundleId, 'com.example.notes');
  assert.equal(r.app.accent, '#2e7d32');
  assert.equal(r.app.device, 'android');
  assert.deepEqual(keys(r, 'high'), ['ConfirmDeleteDialog', 'NoteDetailScreen', 'NoteEditorScreen', 'NoteListScreen', 'SearchScreen', 'SettingsScreen', 'ShareSheetContent']);

  assert.equal(cand(r, 'NotesApp').role, 'container');
  assert.deepEqual(links(r, 'NotesApp'), ['tab NoteListScreen', 'tab SearchScreen', 'tab SettingsScreen']);
  assert.deepEqual(links(r, 'NoteListScreen'), ['push NoteDetailScreen', 'push NoteEditorScreen']);
  assert.deepEqual(links(r, 'NoteDetailScreen'), ['dialog ConfirmDeleteDialog', 'push NoteEditorScreen', 'sheet ShareSheetContent']);
  assert.equal(cand(r, 'NoteListScreen').title, 'Notes', 'stringResource() is resolved through strings.xml');

  for (const hidden of ['NoteListScreenPreview', 'FakeScreen']) assert.ok(!r.candidates.some((c) => c.key === hidden), `${hidden} is not a candidate`);
  assert.equal(cand(r, 'NoteRow').likelihood, 'low');
  assert.equal(cand(r, 'MainActivity').likelihood, 'low', 'an Activity that only hosts Compose is a container');
  const caps = r.hints.find((h) => h.label.startsWith('Declared capabilities'));
  assert.match(caps.label, /camera/);
  assert.match(caps.label, /deep links/);
  assert.match(caps.label, /notifications/);
});

test('Compose: type-safe destinations', () => {
  const r = fixture('android-typesafe');
  assert.equal(r.entry, 'HomeScreen');
  assert.deepEqual(keys(r, 'high'), ['FavoritesScreen', 'HomeScreen', 'RecipeScreen']);
  assert.deepEqual(links(r, 'HomeScreen'), ['push FavoritesScreen', 'push RecipeScreen']);
});

test('Android views: activities, fragments (with and without a body), nav graph', () => {
  const r = fixture('android-views');
  assert.deepEqual(r.stacks.map((s) => s.id), ['android-views']);
  assert.equal(r.entry, 'ProductListFragment');
  assert.deepEqual(keys(r, 'high'), ['CheckoutActivity', 'FilterDialogFragment', 'MainActivity', 'ProductDetailFragment', 'ProductListFragment']);
  assert.deepEqual(links(r, 'ProductListFragment'), ['dialog FilterDialogFragment', 'push ProductDetailFragment']);
  assert.deepEqual(links(r, 'MainActivity'), ['push CheckoutActivity']);
  assert.equal(cand(r, 'ProductDetailFragment').file, 'app/src/main/java/com/example/shop/Fragments.kt', 'a body-less class before it does not swallow its declaration');
  assert.equal(cand(r, 'ProductListFragment').title, 'Products');
  assert.match(r.hints.map((h) => h.label).join('\n'), /home-screen widget/);
});

test('normalizeRoute maps every spelling of a route to one key', () => {
  for (const expr of ['"detail/{id}"', '"detail/$id"', '"detail?x={x}"', 'Screen.Detail.route', 'Routes.DETAIL', 'Detail(id)', 'Screen.Detail.createRoute(id)']) {
    assert.equal(normalizeRoute(expr), 'detail', expr);
  }
});

// ---- Flutter ---------------------------------------------------------------------

test('Flutter: go_router, Navigator, sheets and dialogs', () => {
  const r = fixture('flutter');
  assert.deepEqual(r.stacks.map((s) => s.id), ['flutter']);
  assert.equal(r.entry, 'HomeScreen');
  assert.equal(r.app.name, 'Habit Tracker', 'MaterialApp title wins over the pubspec name');
  assert.deepEqual(keys(r, 'high'), ['EditHabitScreen', 'HabitDetailScreen', 'HomeScreen', 'NewHabitSheet', 'SettingsPage', 'StatsScreen']);
  assert.deepEqual(links(r, 'HomeScreen'), ['push SettingsPage', 'replace HabitDetailScreen', 'sheet NewHabitSheet']);
  assert.deepEqual(links(r, 'HabitDetailScreen'), ['push EditHabitScreen']);
  assert.equal(cand(r, 'HomeScreen').title, 'Today', 'State<T> bodies are attributed to their widget');
  assert.equal(cand(r, 'HabitTile').likelihood, 'low');
  assert.ok(!r.candidates.some((c) => c.key === 'FakeScreen'));
});

test('Flutter: named routes', () => {
  const r = fixture('flutter-named');
  assert.equal(r.entry, 'OverviewPage');
  assert.deepEqual(keys(r, 'high'), ['AddExpensePage', 'HistoryPage', 'OverviewPage']);
  assert.deepEqual(links(r, 'OverviewPage'), ['push AddExpensePage', 'push HistoryPage']);
});

// ---- Web -------------------------------------------------------------------------

test('Next.js app router: groups, dynamic segments, API routes, global navigation', () => {
  const r = fixture('web-next-app');
  assert.deepEqual(r.stacks.map((s) => s.id), ['nextjs-app']);
  assert.equal(r.entry, '/');
  assert.equal(r.app.device, 'web');
  assert.deepEqual(keys(r, 'high'), ['/', '/customers', '/customers/[id]', '/customers/[id]/edit', '/customers/import', '/deals', '/deals/new', '/login', '/settings']);
  assert.deepEqual(links(r, '/customers'), ['link /customers/[id]', 'link /customers/import'], 'template-literal targets match dynamic routes');
  assert.deepEqual(links(r, '/deals/new'), ['replace /deals']);
  assert.equal(cand(r, '/').title, 'Dashboard');
  const nav = r.hints.find((h) => h.label.startsWith('Global navigation'));
  assert.match(nav.label, /\/customers, \/deals, \/settings/);
  assert.ok(!links(r, '/login').length, 'sidebar links are reported once, not on every page');
});

test('Next.js pages router', () => {
  const r = fixture('web-next-pages');
  assert.deepEqual(r.stacks.map((s) => s.id), ['nextjs-pages']);
  assert.deepEqual(keys(r, 'high'), ['/', '/404', '/about', '/posts/[slug]']);
  assert.deepEqual(links(r, '/'), ['link /posts/[slug]']);
});

test('React Router: JSX routes, layouts, nested pages, redirects', () => {
  const r = fixture('web-react-router');
  assert.deepEqual(r.stacks.map((s) => s.id), ['react-router']);
  assert.deepEqual(keys(r, 'high'), ['/', '/boards/[boardId]', '/boards/[boardId]/cards/[cardId]', '/settings']);
  assert.equal(cand(r, '/ (layout)').role, 'container');
  assert.equal(cand(r, '/boards/[boardId]').role, 'screen', 'a route with children but no index child is still a page');
  assert.equal(cand(r, '/settings').file, 'src/pages/Settings.tsx', 'lazy() imports are resolved');
  assert.deepEqual(links(r, '/'), ['link /boards/[boardId]']);
  assert.ok(!r.candidates.some((c) => c.key.includes('[...]')), 'a <Navigate> catch-all is a redirect, not a screen');
});

test('React Router: data router objects', () => {
  const r = fixture('web-react-router-data');
  assert.deepEqual(keys(r, 'high'), ['/', '/clients', '/invoices/[id]']);
  assert.equal(cand(r, '/clients').file, 'src/routes/Clients.tsx');
  assert.deepEqual(links(r, '/'), ['link /invoices/[id]']);
});

test('Vue Router: lazy components and named routes', () => {
  const r = fixture('web-vue-router');
  assert.deepEqual(keys(r, 'high'), ['/', '/favorites', '/recipes/[id]']);
  assert.deepEqual(links(r, '/'), ['link /favorites', 'link /recipes/[id]']);
  assert.deepEqual(links(r, '/recipes/[id]'), ['link /']);
});

test('Nuxt, SvelteKit, Astro, Remix, Angular', () => {
  const nuxt = fixture('web-nuxt');
  assert.deepEqual(keys(nuxt, 'high'), ['/', '/checkout', '/events/[id]', '/tickets']);
  assert.deepEqual(links(nuxt, '/events/[id]'), ['link /checkout']);
  assert.ok(!cand(nuxt, '/events/[id]').signals.includes('payment'), 'a route named checkout is not a payment signal');

  const svelte = fixture('web-sveltekit');
  assert.deepEqual(keys(svelte, 'high'), ['/', '/archive', '/entries/[date]', '/entries/new', '/settings']);
  assert.deepEqual(links(svelte, '/'), ['link /entries/new']);

  const astro = fixture('web-astro');
  assert.deepEqual(keys(astro, 'high'), ['/', '/guides', '/guides/[slug]']);
  assert.match(astro.hints.map((h) => h.label).join('\n'), /Markdown content pages \(1\): \/about/, 'Markdown pages are a hint, not screen candidates');

  const remix = fixture('web-remix');
  assert.deepEqual(keys(remix, 'high'), ['/', '/login', '/notes', '/notes/[noteId]', '/notes/new']);
  assert.deepEqual(links(remix, '/notes'), ['link /notes/new']);

  const angular = fixture('web-angular');
  assert.deepEqual(keys(angular, 'high'), ['/', '/reports', '/vehicles/[id]']);
  assert.deepEqual(links(angular, '/'), ['link /reports', 'link /vehicles/[id]'], 'links in templateUrl files are followed');
});

test('Expo Router: tabs, modal presentation, titles from layouts', () => {
  const r = fixture('rn-expo-router');
  assert.deepEqual(r.stacks.map((s) => s.id), ['expo-router']);
  assert.equal(r.app.device, 'ios');
  assert.deepEqual(keys(r, 'high'), ['/', '/add-plant', '/plant/[id]', '/schedule', '/settings']);
  assert.ok(cand(r, '/schedule').signals.includes('tab'));
  assert.ok(cand(r, '/add-plant').signals.includes('presented:sheet'));
  assert.equal(cand(r, '/plant/[id]').title, 'Plant');
  assert.deepEqual(links(r, '/'), ['link /add-plant', 'link /plant/[id]']);
});

test('React Navigation: screens, nested navigators, named navigation', () => {
  const r = fixture('rn-react-navigation');
  assert.deepEqual(keys(r, 'high'), ['History', 'Home', 'Profile', 'Workout']);
  assert.equal(cand(r, 'Tabs').role, 'container');
  assert.deepEqual(links(r, 'Home'), ['link Workout']);
  assert.equal(cand(r, 'Home').title, 'Today');
  assert.equal(cand(r, 'Profile').file, 'src/screens/ProfileScreen.tsx', 'named imports are resolved');
});

test('plain HTML sites', () => {
  const r = fixture('web-html');
  assert.deepEqual(r.stacks.map((s) => s.id), ['html']);
  assert.equal(r.entry, '/index.html');
  assert.equal(r.app.name, 'Bakery');
  assert.deepEqual(links(r, '/index.html'), ['link /contact.html', 'link /menu.html'], 'external links are dropped');
});

test('route helpers', () => {
  assert.equal(canonicalPath('users/:id'), '/users/[id]');
  assert.equal(canonicalPath('/files/*'), '/files/[...]');
  assert.equal(canonicalPath('/notes/$noteId'), '/notes/[noteId]');
  assert.equal(canonicalPath(''), '/');

  const found = extractLinks('<Link href="/a">A</Link> <a href="https://x.dev">x</a> router.push(`/b/${id}`); navigate("/c"); redirect("/d")');
  assert.deepEqual(found.map((l) => `${l.via} ${l.target}`), ['link /a', 'link /b/[*]', 'link /c', 'replace /d']);

  const jsx = jsxRoutes('<Routes><Route path="/" element={<Shell />}><Route index element={<Home />} /><Route path="about" element={<About />} /></Route></Routes>');
  assert.deepEqual(jsx.map((r) => `${r.path} ${r.component} ${r.layoutOnly}`), ['/ Shell true', '/ Home false', '/about About false']);

  const obj = objectRoutes("const routes = [{ path: '/', component: Shell, children: [{ path: '', component: Home }, { path: 'x/:id', component: () => import('./X.vue') }] }, { path: '/old', redirect: '/' }]");
  assert.deepEqual(obj.map((r) => `${r.path} ${r.component ?? r.importPath} ${r.layoutOnly}`), ['/ Shell true', '/ Home false', '/x/:id ./X.vue false']);
});

// ---- across stacks ---------------------------------------------------------------

test('a directory without UI code reports no stack instead of failing', (t) => {
  const dir = write(tmp(t), { 'README.md': '# nothing here\n', 'server/main.go': 'package main\n' });
  const r = scan(dir);
  assert.deepEqual(r.stacks, []);
  assert.deepEqual(r.candidates, []);
  assert.match(formatScan(r), /No supported UI stack was detected/);
});

test('dependency, build and hidden directories are skipped; --ignore adds more', (t) => {
  const view = (name) => `import SwiftUI\nstruct ${name}: View { var body: some View { Text("x").navigationTitle("${name}") } }\n`;
  const dir = write(tmp(t), {
    'App/HomeView.swift': view('HomeView'),
    'Pods/Lib/LibView.swift': view('LibView'),
    '.build/checkouts/Dep/DepView.swift': view('DepView'),
    'build/GenView.swift': view('GenView'),
    'Legacy/OldView.swift': view('OldView'),
  });
  assert.deepEqual(scan(dir).candidates.map((c) => c.key).sort(), ['HomeView', 'OldView']);
  assert.deepEqual(scan(dir, { ignore: ['Legacy'] }).candidates.map((c) => c.key), ['HomeView']);
});

test('formatScan lists candidates with file, line and transitions', () => {
  const text = formatScan(scan(EXAMPLE), { outFile: '.redesign/scan.json' });
  assert.match(text, /^redesign scan — Tsundoku \[ios\]/);
  assert.match(text, /\[high\]\s+LibraryView\s+Tsundoku\/Views\/Library\/LibraryView\.swift:\d+\s+"本棚"/);
  assert.match(text, /→ push BookDetailView · sheet AddBookSheet/);
  assert.match(text, /Full details .*\.redesign\/scan\.json/);
});
