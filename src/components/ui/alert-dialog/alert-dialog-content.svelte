<script lang="ts">
	import { cn, type WithoutChild, type WithoutChildrenOrChild } from "$lib/utils.js";
	import { AlertDialog as AlertDialogPrimitive } from "bits-ui";
	import type { ComponentProps } from "svelte";
	import AlertDialogOverlay from "./alert-dialog-overlay.svelte";

	let {
		ref = $bindable(null),
		class: className,
		portalProps,
		...restProps
	}: WithoutChild<AlertDialogPrimitive.ContentProps> & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof AlertDialogPrimitive.Portal>>;
	} = $props();
</script>

<AlertDialogPrimitive.Portal {...portalProps}>
	<AlertDialogOverlay />
	<AlertDialogPrimitive.Content
		bind:ref
		data-slot="alert-dialog-content"
		class={cn(
			"bg-popover text-popover-foreground fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border p-5 text-sm shadow-lg outline-hidden sm:max-w-md",
			className
		)}
		{...restProps}
	/>
</AlertDialogPrimitive.Portal>
