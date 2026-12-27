import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { Button } from "./button";
import { Label } from "./field";
import { Input } from "./input";
import { Modal, ModalBody, ModalContent, ModalHeader } from "./modal";
import {
	Sheet,
	SheetBody,
	SheetClose,
	SheetContent,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "./sheet";
import { TextField } from "./text-field";

const meta = {
	title: "Components/Sheet",
	component: SheetContent,
	parameters: {
		layout: "centered",
	},
	tags: ["autodocs"],
	argTypes: {
		position: {
			control: "select",
			options: ["top", "bottom", "left", "right", "start", "end", "center"],
		},
	},
	args: {},
} satisfies Meta<typeof SheetContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	args: {
		children: null,
	},
	render(args) {
		return (
			<Sheet>
				<Button intent="outline">{"Open Sheet"}</Button>
				<SheetContent {...args}>
					<SheetHeader>
						<SheetTitle>{"Edit Profile"}</SheetTitle>
					</SheetHeader>
					<SheetBody>
						<p className="text-sm/6 text-muted-fg">
							{"Make changes to your profile here. Click save when you're done."}
						</p>
					</SheetBody>
					<SheetFooter>
						<Button intent="primary">{"Save changes"}</Button>
					</SheetFooter>
				</SheetContent>
			</Sheet>
		);
	},
};

export const End: Story = {
	args: {
		children: null,
		className: "sm:max-w-2xl",
		position: "end",
	},
	render(args) {
		return (
			<Sheet>
				<Button intent="outline">{"Open End Sheet"}</Button>
				<SheetContent {...args}>
					<SheetHeader
						description={"A wide side panel, for example for a form."}
						title={"New entry"}
					/>
					<SheetBody>
						<p className="text-sm/6 text-muted-fg">{"This sheet slides in from the end."}</p>
					</SheetBody>
					<SheetFooter>
						<SheetClose>{"Cancel"}</SheetClose>
						<Button intent="primary">{"Save"}</Button>
					</SheetFooter>
				</SheetContent>
			</Sheet>
		);
	},
};

export const Left: Story = {
	args: {
		children: null,
		position: "left",
	},
	render(args) {
		return (
			<Sheet>
				<Button intent="outline">{"Open Left Sheet"}</Button>
				<SheetContent {...args}>
					<SheetHeader>
						<SheetTitle>{"Navigation"}</SheetTitle>
					</SheetHeader>
					<SheetBody>
						<p className="text-sm/6 text-muted-fg">{"This sheet slides in from the left."}</p>
					</SheetBody>
				</SheetContent>
			</Sheet>
		);
	},
};

export const Bottom: Story = {
	args: {
		children: null,
		position: "bottom",
	},
	render(args) {
		return (
			<Sheet>
				<Button intent="outline">{"Open Bottom Sheet"}</Button>
				<SheetContent {...args}>
					<SheetHeader>
						<SheetTitle>{"More Options"}</SheetTitle>
					</SheetHeader>
					<SheetBody>
						<p className="text-sm/6 text-muted-fg">{"This sheet slides in from the bottom."}</p>
					</SheetBody>
				</SheetContent>
			</Sheet>
		);
	},
};

/**
 * A sheet makes everything outside of it inert once it has slid in. A dialog which was opened from
 * the sheet before that would become inert as well, and stay that way.
 */
export const OpenDialogWhileEntering: Story = {
	args: {
		children: null,
		position: "end",
	},
	render(args) {
		return (
			<Sheet>
				<Button intent="outline">{"Open sheet"}</Button>
				<SheetContent {...args}>
					<SheetHeader title={"Edit institution"} />
					<SheetBody>
						<Modal>
							<Button intent="outline">{"Create social media"}</Button>
							<ModalContent>
								<ModalHeader title={"New social media"} />
								<ModalBody>
									<TextField>
										<Label>{"Name"}</Label>
										<Input />
									</TextField>
								</ModalBody>
							</ModalContent>
						</Modal>
					</SheetBody>
				</SheetContent>
			</Sheet>
		);
	},
	async play({ canvas }) {
		/** Sheets and dialogs are rendered outside the canvas. */
		const screen = within(document.body);

		await userEvent.click(canvas.getByRole("button", { name: "Open sheet" }));
		const sheet = await screen.findByRole("dialog", { name: "Edit institution" });
		const button = within(sheet).getByRole("button", { name: "Create social media" });

		/** Click as early as the sheet allows it: `userEvent` throws while pointer events are off. */
		await waitFor(
			async () => {
				await userEvent.click(button);
			},
			{ interval: 10, timeout: 3000 },
		);

		const dialog = await screen.findByRole("dialog", { name: "New social media" });
		await waitFor(async () => {
			await expect(document.querySelector("[data-entering]")).toBeNull();
		});
		await expect(dialog.closest("[inert]")).toBeNull();
		await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "Mastodon");
		await expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue("Mastodon");
	},
};
