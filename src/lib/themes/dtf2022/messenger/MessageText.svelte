<script lang="ts">
	import { resolve } from '$app/paths';
	import { dtfTargetToPath, parseDtfUrl } from '$lib/dtfLinks';
	import { getProfilePath, openDtfLink, openProfile } from '$lib/navigation';
	import { parseInline } from '../comments/commentText';

	/** Текст сообщения со ссылками и упоминаниями. Пробелов в разметке нет: переносы в тексте значимы (pre-wrap) */
	let { text }: { text: string } = $props();
</script>

<span class="message-text">{#each parseInline(text) as part}{#if part.type === 'text'}{part.text}{:else if part.type === 'mention'}<a href={resolve(getProfilePath(part.id) as any)} onclick={(e) => openProfile(e, part.id)}>{part.name}</a>{:else}{@const dtfTarget = parseDtfUrl(part.url)}{#if dtfTarget}<a href={resolve(dtfTargetToPath(dtfTarget) as any)} onclick={(e) => openDtfLink(e, part.url)} onauxclick={(e) => openDtfLink(e, part.url)}>{part.url}</a>{:else}<a href={part.url} target="_blank" rel="noopener noreferrer nofollow">{part.url}</a>{/if}{/if}{/each}</span>

<style>
	.message-text {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.message-text a {
		color: var(--text-link);
	}

	.message-text a:hover {
		color: var(--text-hover);
	}
</style>
