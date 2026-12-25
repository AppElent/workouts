import type { SessionImage } from "@foundry/core";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useToast } from "#/components/ui/toast";
import { useI18n } from "#/lib/i18n";

export function renderSessionPng(image: SessionImage) {
	const canvas = document.createElement("canvas");
	canvas.width = 960;
	canvas.height = 540;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas unavailable");
	ctx.fillStyle = "#0a0b09";
	ctx.fillRect(0, 0, 960, 540);
	ctx.fillStyle = "#f2f4ef";
	ctx.font = "600 56px system-ui";
	ctx.fillText(image.heading, 72, 122, 816);
	ctx.fillText(image.sets, 72, 454, 816);
	ctx.fillStyle = "#c8f73c";
	ctx.font = "bold 144px system-ui";
	ctx.fillText(image.minutes, 64, 320, 832);
	const png = canvas.toDataURL("image/png");
	if (!png.startsWith("data:image/png;base64,"))
		throw new Error("PNG unavailable");
	return png;
}

export function SessionShare({ image }: { image: SessionImage }) {
	const { image: copy, cancel } = useI18n().messages.session.summary;
	const toast = useToast();
	const [png, setPng] = useState("");
	const [ready, setReady] = useState(false);
	function close() {
		setPng("");
		setReady(false);
	}
	function fail() {
		close();
		toast.error(copy.error);
	}
	function download() {
		try {
			const link = document.createElement("a");
			link.href = png;
			link.download = "session.png";
			link.click();
			close();
		} catch {
			fail();
		}
	}
	return (
		<>
			<Button
				className="h-11"
				variant="outline"
				onClick={() => {
					try {
						setPng(renderSessionPng(image));
					} catch {
						fail();
					}
				}}
			>
				{copy.open}
			</Button>
			<Modal open={!!png} onOpenChange={close}>
				<ModalHeader title={copy.preview} />
				<div className="grid gap-4 p-5">
					{png && (
						<img
							className="w-full rounded-lg"
							src={png}
							alt={Object.values(image).join(" · ")}
							onLoad={() => setReady(true)}
							onError={fail}
						/>
					)}
					<p className="text-sm text-text-muted">{copy.notice}</p>
					<Button disabled={!ready} onClick={download}>
						{copy.action}
					</Button>
					<Button variant="ghost" onClick={close}>
						{cancel}
					</Button>
				</div>
			</Modal>
		</>
	);
}
