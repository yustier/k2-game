const thisUrl = new URL(location.href);
let thisParams = new URLSearchParams(thisUrl.search);
if (thisParams.has('secret')) {
	const secret = decodeURIComponent(thisParams.get('secret'));
	thisParams.delete('secret');
	const decoded = atob(secret.replace(/-/g, '+').replace(/_/g, '/'));
	thisParams = new URLSearchParams(decodeURIComponent(decoded));
}
const thisUrlBase = location.href.split('?')[0];
// const thisUrlBase = thisUrl.origin + thisUrl.pathname; // どちらでもよい
const thisU = decodeURIComponent(thisParams.get('u') || '');

// MARK: Local

function restoreRulesOpenState() {
	const rulesDetails = document.querySelector('#rules-details');

	localStorage.getItem('rules-open') === 'true' ? rulesDetails.open = true : rulesDetails.open = false;

	rulesDetails.addEventListener('toggle', () => {
		localStorage.setItem('rules-open', rulesDetails.open);
	});
}

function setArticleUrl(url) {
	const articleUrl = document.querySelector('#article-url');
	if (url) {
		articleUrl.value = url;
	} else if (thisU) {
		articleUrl.value = thisU;
	}
}

async function updateArticleUrl() {
	const articleUrl = document.querySelector('#article-url');
	if (!articleUrl.value) {
		// random page
		articleUrl.value = await queryMediaWikiAPIRandom();
	}
	const url = articleUrl.value || articleUrl.placeholder;
	thisParams.set('u', url);
	const mode = document.forms['select-mode'].elements['mode'].value;
	if (mode === 'play') {
		const secret = encodeURIComponent(btoa(thisParams.toString()).replace(/\+/g, '-').replace(/\//g, '_'));
		location.href = thisUrlBase + '?secret=' + secret;
	} else {
		location.href = thisUrlBase + '?' + thisParams.toString();
	}
	if (thisUrl === location.href) {
		location.reload();
	}
}

function updateShownParts() {
	const mode = document.forms['select-mode'].elements['mode'].value;
	const game = document.forms['select-game'].elements['game'].value;

	if (mode === 'play') {
		document.querySelector('#set-article').setAttribute('hidden', true);
		document.querySelector('#guess-area').removeAttribute('hidden');
		document.querySelector('#answer-area').setAttribute('hidden', true);
	} else {
		document.querySelector('#set-article').removeAttribute('hidden');
		document.querySelector('#guess-area').setAttribute('hidden', true);
		document.querySelector('#answer-area').removeAttribute('hidden');
	}

	if (game === 'k2') {
		document.querySelector('#quiz-k2').removeAttribute('hidden');
		document.querySelector('#quiz-image-quiz').setAttribute('hidden', true);
	} else {
		document.querySelector('#quiz-k2').setAttribute('hidden', true);
		document.querySelector('#quiz-image-quiz').removeAttribute('hidden');
	}
}

function showMainApp() {
	updateShownParts();
	document.querySelector('.app').removeAttribute('hidden');
}

let rerollWikiPreviewTimer = null;
let rerollWikiPreviewToken = 0;

function initRerollWiki() {
	const form = document.forms['reroll-wiki'];
	const input = document.querySelector('#reroll-wiki-url');
	const select = document.querySelector('#reroll-wiki-select');
	const error = document.querySelector('#reroll-article-error');

	// よく使うWikiをドロップダウンに追加する.
	const optgroups = new Map();
	for (const wiki of CURATED_WIKIS) {
		let optgroup = optgroups.get(wiki.group);
		if (!optgroup) {
			optgroup = document.createElement('optgroup');
			optgroup.label = wiki.group;
			optgroups.set(wiki.group, optgroup);
			select.appendChild(optgroup);
		}
		const option = document.createElement('option');
		option.value = wiki.value;
		option.textContent = wiki.label;
		optgroup.appendChild(option);
	}

	const poolUrl = thisParams.get('p');
	const articleWiki = thisU && normalizeWikiPrefix(thisU);
	const saved = articleWiki || normalizeWikiPrefix(localStorage.getItem('reroll-wiki') || DEFAULT_WIKI_PREFIX);
	input.value = poolUrl || (saved ? saved.href : DEFAULT_WIKI_PREFIX);
	updateRerollWikiUI();

	select.addEventListener('change', () => {
		if (!select.value) {
			return;
		}
		input.value = select.value;
		error.textContent = '';
		updateRerollWikiUI();
	});
	input.addEventListener('input', () => {
		select.value = '';
		error.textContent = '';
		updateRerollWikiUI(false);
	});
	input.addEventListener('change', () => {
		select.value = '';
		updateRerollWikiUI(false);
	});
	form.addEventListener('submit', async (e) => {
		e.preventDefault();
		await rerollArticle();
	});
}

function updateRerollWikiUI(updateSelect = true) {
	const input = document.querySelector('#reroll-wiki-url');
	const select = document.querySelector('#reroll-wiki-select');
	// const link = document.querySelector('#reroll-random-link');
	const prefix = normalizeWikiPrefix(input.value);
	if (prefix) {
		// link.href = buildSpecialRandomUrl(prefix.href);
	} else {
		// link.removeAttribute('href');
	}
	// 入力が curated 済みのWikiと一致していれば選択状態にする.
	if (updateSelect) {
		let matchedWiki = '';
		if (prefix && !getRandomCategoryTitle(input.value)) {
			for (const option of select.options) {
				if (option.value && new URL(option.value).host === prefix.host) {
					matchedWiki = option.value;
					break;
				}
			}
		}
		select.value = matchedWiki;
	}

	// siteinfo が取れたら, Special:Random のURLを正確な記事パスで上書きする.
	const token = ++rerollWikiPreviewToken;
	window.clearTimeout(rerollWikiPreviewTimer);
	if (!prefix) {
		return;
	}
	rerollWikiPreviewTimer = window.setTimeout(async () => {
		try {
			const site = await getMediaWikiSite(prefix.href);
			if (token !== rerollWikiPreviewToken) {
				return;
			}
			// link.href = buildSpecialRandomUrlFromSite(site);
		} catch (e) {
			// すぐに分かる範囲のURLのままにしておく.
		}
	}, 800);
}

async function rerollArticle() {
	const input = document.querySelector('#reroll-wiki-url');
	const error = document.querySelector('#reroll-article-error');
	const button = document.querySelector('#reroll-article-btn');
	if (button.disabled) {
		return;
	}
	const wikiInput = input.value;
	const prefix = normalizeWikiPrefix(wikiInput);
	if (!prefix) {
		error.textContent = 'WikiのURLを正しく入力してください. (例: https://ja.wikipedia.org/wiki/)';
		return;
	}

	if (!getRandomCategoryTitle(wikiInput)) {
		input.value = prefix.href;
	}
	updateRerollWikiUI();
	error.textContent = '';
	button.disabled = true;
	const buttonText = button.value;
	button.value = '問い合わせ中...';

	try {
		const randomPageURL = await queryMediaWikiAPIRandom(wikiInput);
		thisParams.set('p', wikiInput);
		localStorage.setItem('reroll-wiki', prefix.href);
		setArticleUrl(randomPageURL);
		updateArticleUrl();
	} catch (e) {
		console.error(e);
		error.textContent = 'このWikiからランダムな記事を取得できませんでした. URLが正しいか確認してください.';
	} finally {
		button.disabled = false;
		button.value = buttonText;
	}
}

function getTime() {
	// エラーメッセージに時間を表示するのに使う.
	const now = new Date();
	const h = String(now.getHours()).padStart(2, '0');
	const m = String(now.getMinutes()).padStart(2, '0');
	const s = String(now.getSeconds()).padStart(2, '0');
	const ms = String(now.getMilliseconds()).padStart(3, '0');
	return `${h}:${m}'${s}"${ms}`;
}

// MARK: Queries

const DEFAULT_WIKI_PREFIX = 'https://ja.wikipedia.org/wiki/';
const CURATED_WIKIS = [
	{ group: 'Wikipedia', value: 'https://ja.wikipedia.org/wiki/', label: 'ウィキペディア (ja)' },
	{ group: 'Wikipedia', value: 'https://en.wikipedia.org/wiki/', label: 'Wikipedia (en)' },
	{ group: 'Wikipedia', value: 'https://zh-classical.wikipedia.org/wiki/', label: '維基大典 (zh-classical)' },
	{ group: 'Wiktionary', value: 'https://ja.wiktionary.org/wiki/', label: 'ウィクショナリー (ja)' },
	{ group: 'Wiktionary', value: 'https://en.wiktionary.org/wiki/', label: 'Wiktionary (en)' },
	{ group: 'Wikimedia Project', value: 'https://ja.wikinews.org/wiki/', label: 'ウィキニュース (ja)' },
	{ group: 'Wikimedia Project', value: 'https://en.wikinews.org/wiki/', label: 'Wikinews (en)' },
	{ group: 'その他', value: 'https://ja.minecraft.wiki/w/', label: 'Minecraft Wiki (ja)' },
	{ group: 'その他', value: 'https://minecraft.wiki/w/', label: 'Minecraft Wiki (en)' },
];

const mediaWikiSiteCache = new Map();

function normalizeWikiPrefix(input) {
	// ユーザーのアバウトな入力から Wiki の URL (Special:Random の直前まで) を作る.
	if (!input) {
		return null;
	}
	let value = input.trim();
	if (!value) {
		return null;
	}

	if (value.startsWith('//')) {
		value = 'https:' + value;
	} else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
		// https?:// が省略されていても受け付ける.
		value = 'https://' + value;
	}

	let url;
	try {
		url = new URL(value);
	} catch (e) {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return null;
	}

	url.hash = '';

	// Special:Random または 特別:おまかせ表示 まで入力されていても受け付ける.
	let path = url.pathname;
	try {
		path = decodeURIComponent(path);
	} catch (e) {
		// デコードできない場合はそのまま扱う.
	}
	path = path.replace(/\/(?:Special|特別):(?:Random|おまかせ表示)\/?$/i, '/');

	// 記事URLが入力された場合は, 記事名以降を落として Wiki の URL として扱う.
	const wikiPath = '/wiki/';
	const wikiIndex = path.indexOf(wikiPath);
	if (wikiIndex !== -1 && wikiIndex + wikiPath.length < path.length) {
		path = path.slice(0, wikiIndex + wikiPath.length);
	}
	url.pathname = path;

	// 記事を指定するクエリは落とす.
	for (const key of ['title', 'curid', 'oldid', 'diff', 'action', 'veaction']) {
		url.searchParams.delete(key);
	}

	// ディレクトリを指すURLは末尾に / を付ける (index.php などのファイルは除く).
	if (/\.php\/$/i.test(url.pathname)) {
		url.pathname = url.pathname.replace(/\/$/, '');
	}
	if (url.pathname !== '/' && !url.pathname.endsWith('/') && !/\.php$/i.test(url.pathname)) {
		url.pathname += '/';
	}

	return url;
}

function getRandomCategoryTitle(input) {
	let url;
	try {
		url = new URL(input);
	} catch (e) {
		return null;
	}

	let title = url.searchParams.get('title');
	if (!title) {
		let path = url.pathname;
		try {
			path = decodeURIComponent(path);
		} catch (e) {
			// デコードできない場合はそのまま扱う.
		}
		const wikiIndex = path.indexOf('/wiki/');
		title = wikiIndex === -1 ? '' : path.slice(wikiIndex + '/wiki/'.length);
	}

	const match = title.match(/^(?:Special|特別):(?:RandomInCategory|カテゴリ内おまかせ表示)\/(.+?)\/?$/i);
	return match ? decodePageTitle(match[1]) : null;
}

function getApiUrlCandidates(wikiUrl) {
	// Wiki の URL から MediaWiki API (api.php) の候補を推測する.
	const url = new URL(wikiUrl);
	const origin = url.origin;
	const path = url.pathname;
	const candidates = [];
	const add = (pathname) => {
		const candidate = new URL(pathname, origin);
		candidate.search = '';
		candidate.hash = '';
		if (!candidates.includes(candidate.href)) {
			candidates.push(candidate.href);
		}
	};

	const dir = path.endsWith('/') ? path : path.replace(/[^/]*$/, '');
	const parent = dir === '/' ? '/' : dir.replace(/[^/]+\/$/, '');

	if (/\/api\.php$/i.test(path)) {
		add(path);
	} else if (/\/index\.php$/i.test(path)) {
		add(dir + 'api.php');
	} else if (/\/w\/$/i.test(path)) {
		add(path + 'api.php');
		add(parent + 'api.php');
	} else if (path === '/') {
		add('/w/api.php');
		add('/api.php');
	} else {
		const wikiPath = '/wiki/';
		const wikiIndex = path.indexOf(wikiPath);
		if (wikiIndex !== -1) {
			const base = path.slice(0, wikiIndex + 1);
			add(base + 'w/api.php');
			add(base + 'api.php');
		}
		add(dir + 'api.php');
		if (dir !== '/') {
			add(parent + 'w/api.php');
		}
	}

	// 最後にありがちな場所も試す.
	add('/w/api.php');
	add('/api.php');

	return candidates;
}

async function discoverMediaWikiSite(wikiUrl) {
	// siteinfo を取得して, API のURLと記事のパスを特定する.
	const origin = new URL(wikiUrl).origin;
	const requestParams = {
		origin: '*',
		format: 'json',

		action: 'query',
			meta: 'siteinfo',
			siprop: 'general',
	};

	for (const apiUrl of getApiUrlCandidates(wikiUrl)) {
		try {
			const response = await fetch(apiUrl + '?' + new URLSearchParams(requestParams));
			if (!response.ok) {
				continue;
			}
			const data = await response.json();
			const general = data.query && data.query.general;
			if (!general) {
				continue;
			}
			return {
				apiUrl: apiUrl,
				origin: origin,
				scriptPath: general.scriptpath || '',
				scriptUrl: general.script ? new URL(general.script, origin).href : new URL((general.scriptpath || '').replace(/\/+$/, '') + '/index.php', origin).href,
				articlePath: general.articlepath || '/wiki/$1',
				siteName: general.sitename || '',
			};
		} catch (e) {
			// 次の候補を試す.
		}
	}

	throw new Error('MediaWikiのAPIが見つかりませんでした: ' + wikiUrl);
}

function getMediaWikiSite(wikiUrl) {
	const url = new URL(wikiUrl);
	const key = url.origin + url.pathname;
	let promise = mediaWikiSiteCache.get(key);
	if (!promise) {
		promise = discoverMediaWikiSite(wikiUrl).catch((e) => {
			mediaWikiSiteCache.delete(key);
			throw e;
		});
		mediaWikiSiteCache.set(key, promise);
	}
	return promise;
}

function buildPathUrl(site, value) {
	const articlePath = site.articlePath || '/wiki/$1';
	const encodedValue = encodePageTitle(value);
	if (articlePath.includes('$1')) {
		return new URL(articlePath.replace('$1', encodedValue), site.origin);
	}
	const url = new URL(site.scriptUrl, site.origin);
	url.searchParams.set('title', value.replace(/ /g, '_'));
	return url;
}

function buildArticleUrl(site, title) {
	return buildPathUrl(site, title).href;
}

function buildCuridUrl(site, curid) {
	const url = new URL(site.scriptUrl, site.origin);
	url.searchParams.set('curid', curid);
	return url.href;
}

function encodePageTitle(title) {
	// MediaWiki の記事URL用にタイトルをエンコードする.
	// コロン (名前空間) とスラッシュ (サブページ) はそのまま残す.
	return encodeURIComponent(title.replace(/ /g, '_'))
		.replace(/%2F/gi, '/')
		.replace(/%3A/gi, ':');
}

function buildFilePathUrl(site, fileName) {
	const url = buildPathUrl(site, 'Special:FilePath/' + fileName);
	url.searchParams.set('height', '1000');
	url.searchParams.set('width', '1000');
	return url.href;
}

function buildSpecialRandomUrl(wikiUrl) {
	const url = new URL(wikiUrl);
	if (/\/api\.php$/i.test(url.pathname)) {
		url.pathname = url.pathname.replace(/api\.php$/i, 'index.php');
	}
	if (/\/index\.php$/i.test(url.pathname)) {
		url.searchParams.set('title', 'Special:Random');
		return url.href;
	}
	url.search = '';
	url.hash = '';
	if (!url.pathname.endsWith('/')) {
		url.pathname += '/';
	}
	url.pathname += 'Special:Random';
	return url.href;
}

function buildSpecialRandomUrlFromSite(site) {
	// MediaWiki の wgArticlePath から Special:Random のURLを作る.
	const articlePath = site.articlePath || '/wiki/$1';
	if (articlePath.includes('$1')) {
		return new URL(articlePath.replace('$1', 'Special:Random'), site.origin).href;
	}
	const url = new URL(site.scriptUrl, site.origin);
	url.searchParams.set('title', 'Special:Random');
	return url.href;
}

function decodePageTitle(title) {
	try {
		return decodeURIComponent(title).replace(/_/g, ' ');
	} catch (e) {
		return title.replace(/_/g, ' ');
	}
}

async function getPageTitle() {
	const targetUrl = new URL(thisU);
	if (targetUrl.searchParams.has('curid')) {
		return await queryMediaWikiAPIPagename(targetUrl.searchParams.get('curid'));
	}
	if (targetUrl.searchParams.has('title')) {
		return targetUrl.searchParams.get('title').replace(/_/g, ' ');
	}

	const site = await getMediaWikiSite(thisU);
	const articlePath = site.articlePath || '/wiki/$1';
	const markerIndex = articlePath.indexOf('$1');
	if (markerIndex !== -1) {
		const prefix = articlePath.slice(0, markerIndex);
		const suffix = articlePath.slice(markerIndex + 2);
		if (targetUrl.pathname.startsWith(prefix)) {
			let title = targetUrl.pathname.slice(prefix.length);
			if (suffix && title.endsWith(suffix)) {
				title = title.slice(0, -suffix.length);
			}
			return decodePageTitle(title);
		}
	}

	// 記事パスが特定できなかった場合のフォールバック.
	const path = targetUrl.pathname;
	const wikiIndex = path.indexOf('/wiki/');
	if (wikiIndex !== -1) {
		return decodePageTitle(path.slice(wikiIndex + '/wiki/'.length));
	}
	return decodePageTitle(path.slice(path.lastIndexOf('/') + 1));
}

async function queryMediaWikiAPIRandom(wikiPrefix = DEFAULT_WIKI_PREFIX) {
	// MediaWiki API を呼び出して, 指定した Wiki のランダムなページのURLを1つ取得する.
	// 詳細: https://www.mediawiki.org/wiki/API:Random
	const prefix = normalizeWikiPrefix(wikiPrefix);
	if (!prefix) {
		throw new Error('WikiのURLが正しくありません.');
	}
	const site = await getMediaWikiSite(prefix.href);
	const categoryTitle = getRandomCategoryTitle(wikiPrefix);
	if (categoryTitle) {
		let selectedPage = null;
		let memberCount = 0;
		let continuation = {};
		do {
			const requestParams = {
				origin: '*',
				format: 'json',
				action: 'query',
				list: 'categorymembers',
				cmtitle: 'Category:' + categoryTitle,
				cmnamespace: 0,
				cmlimit: 'max',
				...continuation,
			};
			const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
			if (!response.ok) {
				throw new Error('カテゴリ内のページを取得できませんでした.');
			}
			const data = await response.json();
			const members = data.query && data.query.categorymembers;
			if (!Array.isArray(members)) {
				throw new Error('カテゴリ内のページを取得できませんでした.');
			}
			for (const page of members) {
				memberCount += 1;
				if (Math.random() < 1 / memberCount) {
					selectedPage = page;
				}
			}
			continuation = data.continue || null;
		} while (continuation);

		if (!selectedPage) {
			throw new Error('カテゴリ内にページがありません.');
		}
		return buildCuridUrl(site, selectedPage.pageid);
	}

	const requestParams = {
		origin: '*',
		format: 'json',

		action: 'query',
			list: 'random',
				rnnamespace: 0,
				rnlimit: 1,
	};

	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	if (!response.ok) {
		throw new Error('ランダムな記事を取得できませんでした.');
	}
	const data = await response.json();
	const page = data.query && data.query.random && data.query.random[0];
	if (!page) {
		throw new Error('ランダムな記事を取得できませんでした.');
	}
	// アドレスバーに記事名が出ないように curid を使う.
	return buildCuridUrl(site, page.id);
}

async function queryMediaWikiAPIPagename(curid) {
	// curid (pageId) からページ名を取得する.
	// CirrusSearch の Morelike 機能で使う.
	// 詳細: https://www.mediawiki.org/wiki/Extension:CirrusSearch#Morelike
	const requestParams = {
		origin: '*',
		format: 'json',

		action: 'query',
			// pageids: new URL(thisU).searchParams.get('curid'),
			pageids: curid,
	};

	const site = await getMediaWikiSite(thisU);

	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	const data = await response.json();
	return data.query.pages[Object.keys(data.query.pages)[0]].title;
}

async function queryMediaWikiAPIMlt() {
	// Wikipediaが使っている RelatedArticles 拡張機能と同様に MediaWiki API を呼び出す.
	// 内容: https://github.com/wikimedia/mediawiki-extensions-RelatedArticles/blob/master/resources/ext.relatedArticles.readMore/RelatedPagesGateway.js
	// RelatedArticles 拡張機能は内部で CirrusSearch の Morelike という機能を使っている.
	// 詳細: https://www.mediawiki.org/wiki/Extension:RelatedArticles
	const requestParams = {
		origin: '*',
		format: 'json',

		uselang: 'content',
		action: 'query',
			generator: 'search',
				gsrnamespace: 0,
				gsrqiprofile: 'classic_noboostlinks',
				gsrlimit: 3,
			prop: 'pageimages|description',
				piprop: 'thumbnail',
				pithumbsize: 160,
	};

	const site = await getMediaWikiSite(thisU);

	const pageTitle = await getPageTitle();
	requestParams.gsrsearch = 'morelike:' + pageTitle;

	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	const data = await response.json();
	return data;
}

async function queryMediaWikiAPIRedirects() {
	// MediaWiki API を呼び出して, リダイレクト一覧を取得する.
	// 詳細: https://www.mediawiki.org/wiki/API:Redirects

	const requestParams = {
		origin: '*',
		format: 'json',
		formatversion: 2,

		action: 'query',
			prop: 'redirects',
				rdlimit: 'max',
				rdnamespace: 0,
				rdprop: 'title',
	}

	const targetUrl = new URL(thisU);
	if (targetUrl.searchParams.has('curid')) {
		const curid = targetUrl.searchParams.get('curid');
		requestParams.pageids = curid;
	} else {
		requestParams.titles = await getPageTitle();
	}

	const site = await getMediaWikiSite(thisU);
	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	const data = await response.json();
	return data;
}

async function queryMediaWikiDisambiguation() {
	// MediaWiki API を呼び出して, 曖昧さ回避ページの一覧を取得する.
	// 詳細: https://www.mediawiki.org/wiki/API:Linkshere

	const requestParams = {
		origin: '*',
		format: 'json',

		action: 'query',
			list: 'search',
				srnamespace: 0,
				srlimit: 'max',
	};

	const pageTitle = await getPageTitle();
	const searchQuery = `linksto:"${pageTitle}" incategory:"曖昧さ回避" OR hastemplate:"Otheruses" OR hastemplate:"Otheruseslist" OR hastemplate:"Otheruses2" OR hastemplate:"For" OR hastemplate:"Other people" OR hastemplate:"Other ships" OR hastemplate:"混同" OR hastemplate:"簡易区別" OR hastemplate:"別人"`;
	/**
	 *  現状だとこの方式は使えないっぽい.
	 *
	 *  AND and OR do not interact predictably with special keywords (like
	 *  insource: or hastemplate:) or with namespaces (like Talk: or User:)
	 *  and probably should not be used in conjunction with either.
	 *
	 *  詳細: https://www.mediawiki.org/wiki/Help:CirrusSearch/Logical_operators
	 */
	requestParams.srsearch = searchQuery;

	const site = await getMediaWikiSite(thisU);
	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	const data = await response.json();

	return data;
}

async function queryMediaWikiAPIImageList() {
	// MediaWiki API を呼び出して, 記事内の画像一覧を取得する.
	// 詳細: https://www.mediawiki.org/wiki/API:Parsing_wikitext
	const requestParams = {
		origin: '*',
		format: 'json',

		action: 'parse',
			prop: 'wikitext|images',
	}

	const targetUrl = new URL(thisU);
	if (targetUrl.searchParams.has('curid')) {
		const curid = targetUrl.searchParams.get('curid');
		requestParams.pageid = curid;
	} else {
		requestParams.page = await getPageTitle();
	}

	const site = await getMediaWikiSite(thisU);
	const response = await fetch(site.apiUrl + '?' + new URLSearchParams(requestParams));
	const data = await response.json();

	const images = data.parse.images;
	const wikitext = data.parse.wikitext['*'];

	const foundImages = [];

	for (const image of images) {
		imageWithSpace = image.replace(/_/g, ' ');

		let firstPos = Number.MAX_SAFE_INTEGER;
		for (const ptrn of [image, imageWithSpace]) {
			const pos = wikitext.indexOf(ptrn);
			if (pos !== -1 && pos < firstPos) {
				firstPos = pos;
			}
		}

		if (firstPos !== Number.MAX_SAFE_INTEGER) { // if found
			foundImages.push({
				image: image,
				pos: firstPos,
			});
		}
	}

	foundImages.sort((a, b) => a.pos - b.pos);
	const imageList = foundImages.map((e) => e.image);
	return imageList;
}

// MARK: Async

async function setArticleUrlByTitle() {
	setArticleUrl(thisU);
	const urlThisU = new URL(thisU);
	if (urlThisU.searchParams.has('curid')) {
		const curid = urlThisU.searchParams.get('curid');
		const pageTitle = await queryMediaWikiAPIPagename(curid);
		if (pageTitle) {
			const site = await getMediaWikiSite(thisU);
			setArticleUrl(buildArticleUrl(site, pageTitle));
		}
	}
}

async function getArticleTitle() {
	const data = await window.mediaWikiAPIResponseRedirects;
	return data.query.pages[Object.keys(data.query.pages)[0]].title;
}

async function getAllRedirects() {
	const data = await window.mediaWikiAPIResponseRedirects;
	const page = data.query.pages[Object.keys(data.query.pages)[0]];
	const redirects = [];

	const redirectsData = page.redirects;
	if (!redirectsData) {
		return redirects;
	}
	for (const redirect of redirectsData) {
		redirects.push(redirect.title);
	}
	return redirects;
}

async function getAllDisambiguation() {
	return; // TODO: この関数は書きかけ. というか, 書き直し中で, 処理が大幅に変わる予定. 詳細は queryMediaWikiDisambiguation() も参照せよ.

	const data = await window.mediaWikiAPIResponseDisambiguation;

	const pages = data.query ? data.query.pages : {};
	const results = [];

	// 対象テンプレート名（"Template:"は除去して比較）
	const otherTemplates = [
		"Otheruses",
		"Otheruseslist",
		"Otheruses2",
		"For",
		"Other people",
		"Other ships",
		"混同",
		"簡易区別",
		"別人"
	];

	for (const pageId in pages) {
		const page = pages[pageId];
		let isDisambiguation = false;

		// まずカテゴリ情報でチェック（{{Aimai}}はCategory:曖昧さ回避で判別）
		if (page.categories) {
			for (const cat of page.categories) {
				if (cat.title === "Category:曖昧さ回避") {
					isDisambiguation = true;
					break;
				}
			}
		}

		// カテゴリに当てはまらなかったらテンプレート呼び出しの引数をチェック
		if (!isDisambiguation && page.templates) {
			for (const tmpl of page.templates) {
				const tmplName = tmpl.title.replace(/^Template:/, '').trim();
				if (otherTemplates.includes(tmplName)) {
					isDisambiguation = true;
					break;
				}
			}
		}

		if (isDisambiguation) {
			results.push({
				pageid: page.pageid,
				title: page.title
			});
		}
	}

	return results;
}

async function getAllAnswers() {
	const answers = [];
	answers.push(await getArticleTitle());
	answers.push(...await getAllRedirects());
	return answers;
}

async function getCurid() {
	const data = await window.mediaWikiAPIResponseRedirects;
	const page = data.query.pages[Object.keys(data.query.pages)[0]];
	return page.pageid;
}

async function checkGuess(e) {
	e.preventDefault();
	const guess = document.querySelector('#guess-input').value.replace(/_/g, ' ');
	const answers = await getAllAnswers();
	if (answers.includes(guess)) {
		const p = document.createElement('p');
		p.className = 'good';
		p.textContent = '正解です! (' + getTime() + ' あなたの解答: ' + guess + ')';
		document.querySelector('#guess-history').appendChild(p);
		document.querySelector('#answer-area').removeAttribute('hidden');
	} else if (guess === '') {
	} else {
		const p = document.createElement('p');
		p.className = 'err';
		p.textContent = '不正解です. (' + getTime() + ' あなたの解答: ' + guess + ')';
		document.querySelector('#guess-history').appendChild(p);
	}
	document.querySelector('#guess-input').value = '';
	document.querySelector('#guess-input').focus();
}

function surrender(e) { // asyncじゃないよ
	e.preventDefault();
	const p = document.createElement('p');
	p.className = 'err';
	p.textContent = 'あなたは降参しました. (' + getTime() + ')';
	document.querySelector('#guess-history').appendChild(p);
	document.querySelector('#answer-area').removeAttribute('hidden');
}

async function writeMlt() {
	const mlt = document.querySelector('#mlt');
	mlt.innerHTML = '';
	const data = await window.mediaWikiAPIResponseMlt;
	const pages = data.query.pages;
	for (const pageId in pages) {
		const page = pages[pageId];
		const tr = document.createElement('tr');

		const img = document.createElement('img');
		if (page.thumbnail) {
			img.src = page.thumbnail.source;
		} else {
			img.src = 'noimage.svg';
			img.className = 'noimage';
		}
		const imgTd = document.createElement('td');
		imgTd.appendChild(img);
		imgTd.className = 'mlt-img';
		tr.appendChild(imgTd);

		const textTd = document.createElement('td');
		textTd.className = 'mlt-text';

		const name = document.createElement('span');
		name.className = 'mlt-name';
		name.textContent = page.title;
		textTd.appendChild(name);
		if (page.description) {
			const desc = document.createElement('span');
			desc.className = 'mlt-desc';
			desc.textContent = page.description;
			textTd.appendChild(document.createElement('br'));
			textTd.appendChild(desc);
		}
		tr.appendChild(textTd);
		mlt.appendChild(tr);
	}
}

async function writeAnswers() {
	const answersUl = document.querySelector('#answer-list');
	const pageTitle = await getArticleTitle();
	const firstLi = document.createElement('li');
	const firstLiText = document.createElement('span');
	firstLiText.className = 'article-name';
	firstLiText.textContent = pageTitle;
	for (const e of document.querySelectorAll('.article-name')) {
		if (thisParams.has('mode') && thisParams.get('mode') === 'play') {
			e.textContent = '当該記事';
		} else {
			e.textContent = pageTitle;
		}
	}
	firstLi.appendChild(firstLiText);
	answersUl.appendChild(firstLi);

	const redirects = await getAllRedirects();
	redirects.sort((a, b) => a.localeCompare(b, 'ja'));
	for (const redirect of redirects) {
		const li = document.createElement('li');
		li.textContent = redirect;
		answersUl.appendChild(li);
	}

	let copyAnswerText = '答';
	switch (redirects.length) {
		case 0:
			copyAnswerText += ': ' + pageTitle + '\n';
			break;
		case 1:
			copyAnswerText += ': ' + pageTitle + ' または ' + redirects[0] + '\n';
			break;
		default:
			// copyAnswerText += 'は次のいずれか:\n';
			// for (const answer of [pageTitle, ...redirects]) {
			// 	copyAnswerText += '- ' + answer + '\n';
			// }
			copyAnswerText += ': ' + pageTitle + ' など\n';
			break;
	}
	const curid = await getCurid();
	const site = await getMediaWikiSite(thisU);
	const curidUrl = buildCuridUrl(site, curid);
	copyAnswerText += curidUrl;
	const copyAnswer = document.querySelector('#copy-answer');
	copyAnswer.textContent = copyAnswerText;

	const lines = copyAnswerText.split('\n').length;
	copyAnswer.style.height = 1.2 * lines + 'em';

	const params = new URLSearchParams(thisParams.toString());
	params.delete('u');
	if (params.has('share')) {
		params.delete('share');
	}
	params.set('u', curidUrl);
	params.set('mode', 'play');
	params.set('share', '1');
	const paramsText = params.toString();
	const secret = encodeURIComponent(btoa(paramsText).replace(/\+/g, '-').replace(/\//g, '_'));
	const copyLink = document.querySelector('#copy-link');
	copyLink.textContent = thisUrlBase + '?secret=' + secret;
}

// MARK: Main

async function init() {
	initRerollWiki();

	document.forms['select-mode'].addEventListener('change', () => {
		thisParams.set('mode', document.forms['select-mode'].elements['mode'].value);
		// モードをsetに変更した場合shareパラメータを剥がす
		if (thisParams.get('mode') === 'set' && thisParams.has('share')) {
			thisParams.delete('share');
		}
		location.href = thisUrlBase + '?' + thisParams.toString();
		updateShownParts();
	});
	document.forms['select-game'].addEventListener('change', () => {
		thisParams.set('game', document.forms['select-game'].elements['game'].value);
		location.href = thisUrlBase + '?' + thisParams.toString();
		updateShownParts();
	});

	document.querySelector('#set-article-btn').addEventListener('click', (e) => {
		e.preventDefault();
		updateArticleUrl();
	});

	document.querySelector('#show-next-image-btn').addEventListener('click', async () => {
		const showNextImageBtn = document.querySelector('#show-next-image-btn');
		showNextImageBtn.setAttribute('disabled', true);

		const articleImages = document.querySelector('#article-images');
		await queryMediaWikiAPIImageList();
		const fileName = window.mediaWikiAPIResponseImageList.shift();
		if (!fileName) {
			document.querySelector('#show-next-image-btn').setAttribute('disabled', true);
			document.querySelector('#show-all-images-btn').setAttribute('disabled', true);
			const err = document.createElement('p');
			err.className = 'err';
			err.textContent = 'この記事には画像がありません.';
			document.querySelector('#quiz-image-quiz').appendChild(err);
			return;
		}
		const img = document.createElement('img');
		const site = await getMediaWikiSite(thisU);
		img.src = buildFilePathUrl(site, fileName);
		img.className = 'article-image';
		articleImages.appendChild(img);

		if (window.mediaWikiAPIResponseImageList.length === 0) {
			document.querySelector('#show-next-image-btn').setAttribute('disabled', true);
			document.querySelector('#show-all-images-btn').setAttribute('disabled', true);
			return;
		}

		// cooldown
		let count = 5;
		showNextImageBtn.textContent = '次を表示 (' + count + ')';
		const interval = setInterval(() => {
			count--;
			showNextImageBtn.textContent = '次を表示 (' + count + ')';
			if (count <= 0) {
				clearInterval(interval);
				showNextImageBtn.removeAttribute('disabled');
				showNextImageBtn.textContent = '次を表示';
			}
		}, 1000);
	});
	document.querySelector('#show-all-images-btn').addEventListener('click', async () => {
		const articleImages = document.querySelector('#article-images');
		await queryMediaWikiAPIImageList();
		if (window.mediaWikiAPIResponseImageList.length === 0) {
			const err = document.createElement('p');
			err.className = 'err';
			err.textContent = 'この記事には画像がありません.';
			document.querySelector('#quiz-image-quiz').appendChild(err);
		} else {
			const site = await getMediaWikiSite(thisU);
			for (const image of window.mediaWikiAPIResponseImageList) {
				const img = document.createElement('img');
				img.src = buildFilePathUrl(site, image);
				img.className = 'article-image';
				articleImages.appendChild(img);
			}
		}
		document.querySelector('#show-next-image-btn').setAttribute('disabled', true);
		document.querySelector('#show-all-images-btn').setAttribute('disabled', true);
	});

	document.querySelector('#guess-btn').addEventListener('click', checkGuess);
	document.querySelector('#surrender-btn').addEventListener('click', surrender);

	document.querySelector('#copy-answer-btn').addEventListener('click', (e) => {
		e.preventDefault();
		const copyAnswer = document.querySelector('#copy-answer');
		const copyAnswerResult = document.querySelector('#copy-answer-result');
		navigator.clipboard.writeText(copyAnswer.textContent).then(() => {
			copyAnswerResult.className = 'good';
			copyAnswerResult.textContent = 'クリップボードにコピーしました. (' + getTime() + ')';
		}).catch((err) => {
			copyAnswerResult.className = 'err';
			copyAnswerResult.textContent = 'クリップボードへのコピーに失敗しました. (' + getTime() + ')\n' + err;
		});
	});
	document.querySelector('#copy-link-btn').addEventListener('click', (e) => {
		e.preventDefault();
		const copyLink = document.querySelector('#copy-link');
		const copyLinkResult = document.querySelector('#copy-link-result');
		navigator.clipboard.writeText(copyLink.textContent).then(() => {
			copyLinkResult.className = 'good';
			copyLinkResult.textContent = 'クリップボードにコピーしました. (' + getTime() + ')';
		}).catch((err) => {
			copyLinkResult.className = 'err';
			copyLinkResult.textContent = 'クリップボードへのコピーに失敗しました. (' + getTime() + ')\n' + err;
		});
	});

	if (thisParams.has('share') && thisParams.get('share') === '1') {
		document.querySelector('#k2').setAttribute('disabled', true);
		document.querySelector('#image-quiz').setAttribute('disabled', true);
	}

	restoreRulesOpenState();

	if (thisParams.has('mode')) {
		document.forms['select-mode'].elements['mode'].value = thisParams.get('mode');
	}
	if (thisParams.has('game')) {
		document.forms['select-game'].elements['game'].value = thisParams.get('game');
	}

	document.querySelector('#no-js').textContent = '問い合わせ中...';

	if (!thisU) {
		document.querySelector('#no-js').setAttribute('hidden', true);
		showMainApp();
		return;
	}

	// showMainApp(); // 開発中はここで表示しておく
	// return; // コード編集前にreturnせよ

	// ここまではクエリしなくてよい操作
	try {
		await setArticleUrlByTitle();
		window.mediaWikiAPIResponseRedirects = await queryMediaWikiAPIRedirects();
		// window.mediaWikiAPIResponseDisambiguation = await queryMediaWikiDisambiguation();
		window.mediaWikiAPIResponseMlt = await queryMediaWikiAPIMlt();
		window.mediaWikiAPIResponseImageList = await queryMediaWikiAPIImageList();
	} catch (e) {
		console.error(e);
		const err = document.createElement('p');
		err.className = 'err';
		err.textContent = '有効なMediaWikiの記事URLを指定してください.';
		document.querySelector('#set-article').appendChild(err);
		document.querySelector('#no-js').setAttribute('hidden', true);
		showMainApp();
		return;
	}
	// ここからクエリが必要な操作 (await)

	try {
		await writeMlt();
	} catch (e) {
		console.error(e);
		const err = document.createElement('p');
		err.className = 'err';
		err.innerHTML = 'このWikiには<a href="https://www.mediawiki.org/wiki/Extension:RelatedArticles">関連ページ機能</a>がありません.';
		document.querySelector('#quiz-k2').appendChild(err);
	}
	await writeAnswers();

	// ページを表示
	document.querySelector('#no-js').setAttribute('hidden', true);
	showMainApp();
}

init();
