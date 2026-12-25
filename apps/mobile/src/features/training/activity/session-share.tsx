import type { SessionImage } from "@foundry/core";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { Image, ScrollView, View } from "react-native";
import Svg, { Rect, Text } from "react-native-svg";
import { useI18n } from "../../../i18n";
import { spacing, type, useTokens } from "../../../theme";
import { GhostButton, PrimaryButton } from "../../../ui/button";
import { Modal } from "../../../ui/modal";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";

export async function sharePng(png: string) {
	// Do not reuse a URI that Android may already have granted to a recipient.
	const directory = new Directory(Paths.cache, randomUUID());
	directory.create();

	try {
		const file = new File(directory, "session.png");
		file.create();
		file.write(png, { encoding: "base64" });
		await Sharing.shareAsync(file.uri, {
			mimeType: "image/png",
			UTI: "public.png",
		});
	} finally {
		directory.delete();
	}
}

export function SessionShare({ image }: { image: SessionImage }) {
	const [open, setOpen] = useState(false);
	const toast = useToast();
	const copy = useI18n().t.workoutSummary.image;
	return (
		<>
			<GhostButton label={copy.open} onPress={() => setOpen(true)} />
			{open && (
				<Preview
					image={image}
					close={(error = false) => {
						setOpen(false);
						if (error) toast.error(copy.error);
					}}
				/>
			)}
		</>
	);
}

function Preview({
	image,
	close,
}: {
	image: SessionImage;
	close: (error?: boolean) => void;
}) {
	const { image: copy, cancel } = useI18n().t.workoutSummary;
	const colors = useTokens();
	const svg = useRef<Svg>(null);
	const [png, setPng] = useState("");
	const [ready, setReady] = useState(false);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (ready) return;
		const timer = setTimeout(() => close(true), 10000);
		return () => clearTimeout(timer);
	}, [ready, close]);
	function render() {
		try {
			svg.current?.toDataURL(
				(data) => {
					if (!data) {
						close(true);
						return;
					}
					setPng(data.replace(/\s/g, ""));
				},
				{ width: 960, height: 540 },
			);
		} catch {
			close(true);
		}
	}
	async function share() {
		setBusy(true);
		try {
			await sharePng(png);
			close();
		} catch {
			close(true);
		}
	}
	return (
		<Modal
			presentationStyle="pageSheet"
			onRequestClose={() => {
				if (!busy) close();
			}}
		>
			<ScrollView
				style={{ backgroundColor: colors.bg }}
				contentContainerStyle={{
					flexGrow: 1,
					justifyContent: "center",
					padding: spacing.lg,
					gap: spacing.md,
				}}
			>
				<AppText variant="heading" accessibilityRole="header">
					{copy.preview}
				</AppText>
				<View style={{ aspectRatio: 16 / 9, width: "100%" }}>
					{png ? (
						<Image
							source={{ uri: `data:image/png;base64,${png}` }}
							style={{ width: "100%", height: "100%" }}
							accessibilityLabel={Object.values(image).join(" · ")}
							accessible
							onLoad={() => setReady(true)}
							onError={() => close(true)}
						/>
					) : (
						<Svg
							ref={svg}
							width="100%"
							height="100%"
							viewBox="0 0 960 540"
							onLayout={render}
						>
							<Rect width={960} height={540} fill="#0a0b09" />
							<Text
								fill="#f2f4ef"
								fontSize={type.metric.fontSize * 2}
								fontWeight="600"
								x={72}
								y={122}
							>
								{image.heading}
							</Text>
							<Text
								fill="#c8f73c"
								fontSize={Math.min(
									type.valueMedium.fontSize * 3,
									1250 / image.minutes.length,
								)}
								fontWeight="bold"
								x={64}
								y={320}
							>
								{image.minutes}
							</Text>
							<Text
								fill="#f2f4ef"
								fontSize={type.metric.fontSize * 2}
								fontWeight="600"
								x={72}
								y={454}
							>
								{image.sets}
							</Text>
						</Svg>
					)}
				</View>
				<AppText>{copy.notice}</AppText>
				<PrimaryButton
					label={copy.action}
					loading={busy}
					disabled={!ready}
					onPress={() => void share()}
				/>
				<GhostButton label={cancel} disabled={busy} onPress={() => close()} />
			</ScrollView>
		</Modal>
	);
}
