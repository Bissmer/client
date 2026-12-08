const HOVER_RE = /:hover(?![\w-])/;
const HOVER_MEDIA_RE = /\b(?:any-)?hover\b/;

interface PostcssNode {
	type: string;
	name?: string;
	params?: string;
	parent?: PostcssNode;
}

interface PostcssRule extends PostcssNode {
	selectors: string[];
	replaceWith(node: PostcssNode): void;
	clone(overrides?: { selectors?: string[] }): PostcssRule;
	after(node: PostcssNode): void;
}

interface PostcssAtRule extends PostcssNode {
	append(node: PostcssNode): void;
}

interface PostcssRoot {
	walkRules(cb: (rule: PostcssRule) => void): void;
}

interface PostcssHelpers {
	AtRule: new (opts: { name: string; params: string }) => PostcssAtRule;
}

function hasHoverMediaAncestor(node: PostcssNode): boolean {
	for (let cur = node.parent; cur; cur = cur.parent) {
		if (cur.type === 'atrule' && cur.name === 'media' && HOVER_MEDIA_RE.test(cur.params ?? '')) {
			return true;
		}
	}
	return false;
}

/**
 * Оборачивает `:hover`-правила в `@media (hover: hover)` при сборке и в dev,
 * чтобы на тач-экранах hover не залипал после нажатия.
 */
export function guardHoverPlugin() {
	return {
		postcssPlugin: 'redtf-guard-hover',
		Once(root: PostcssRoot, { AtRule }: PostcssHelpers) {
			const rules: PostcssRule[] = [];
			root.walkRules((rule) => {
				if (HOVER_RE.test(rule.selectors.join(',')) && !hasHoverMediaAncestor(rule)) {
					rules.push(rule);
				}
			});

			for (const rule of rules) {
				const hover: string[] = [];
				const other: string[] = [];
				for (const sel of rule.selectors) {
					(HOVER_RE.test(sel) ? hover : other).push(sel);
				}
				if (hover.length === 0) continue;

				const media = new AtRule({ name: 'media', params: '(hover: hover)' });
				if (other.length === 0) {
					rule.replaceWith(media);
					media.append(rule);
				} else {
					const hoverRule = rule.clone({ selectors: hover });
					rule.selectors = other;
					media.append(hoverRule);
					rule.after(media);
				}
			}
		}
	};
}
