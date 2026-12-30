import {
	ChartBarIcon,
	Cog6ToothIcon,
	DocumentIcon,
	HomeIcon,
	UserGroupIcon,
} from "@heroicons/react/20/solid";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Fragment, useState } from "react";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";

import { Button } from "./button";
import {
	CommandMenu,
	CommandMenuFooter,
	CommandMenuItem,
	CommandMenuList,
	CommandMenuSearch,
	CommandMenuSection,
	CommandMenuSeparator,
} from "./command-menu";

const meta = {
	title: "Components/CommandMenu",
	component: CommandMenu,
	parameters: {
		layout: "centered",
	},
	tags: ["autodocs"],
	args: {},
} satisfies Meta<typeof CommandMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	args: {
		children: null,
	},
	render() {
		const [isOpen, setIsOpen] = useState(false);

		return (
			<Fragment>
				<Button
					intent="outline"
					onPress={() => {
						setIsOpen(true);
					}}
				>
					{"Open Command Menu"}
				</Button>
				<CommandMenu isOpen={isOpen} onOpenChange={setIsOpen}>
					<CommandMenuSearch placeholder={"Search..."} />
					<CommandMenuList>
						<CommandMenuSection label={"Navigation"}>
							<CommandMenuItem textValue={"Home"}>
								<HomeIcon />
								{"Home"}
							</CommandMenuItem>
							<CommandMenuItem textValue={"Dashboard"}>
								<ChartBarIcon />
								{"Dashboard"}
							</CommandMenuItem>
							<CommandMenuItem textValue={"Team"}>
								<UserGroupIcon />
								{"Team"}
							</CommandMenuItem>
						</CommandMenuSection>
						<CommandMenuSeparator />
						<CommandMenuSection label={"Resources"}>
							<CommandMenuItem textValue={"Documents"}>
								<DocumentIcon />
								{"Documents"}
							</CommandMenuItem>
							<CommandMenuItem textValue={"Settings"}>
								<Cog6ToothIcon />
								{"Settings"}
							</CommandMenuItem>
						</CommandMenuSection>
					</CommandMenuList>
					<CommandMenuFooter>
						<span>
							{"Press "}
							<kbd>{"↑"}</kbd>
							<kbd>{"↓"}</kbd>
							{" to navigate, "}
							<kbd>{"↵"}</kbd>
							{" to select"}
						</span>
					</CommandMenuFooter>
				</CommandMenu>
			</Fragment>
		);
	},
};

export const WithShortcut: Story = {
	args: {
		children: null,
	},
	render() {
		const [isOpen, setIsOpen] = useState(false);

		return (
			<Fragment>
				<Button
					intent="outline"
					onPress={() => {
						setIsOpen(true);
					}}
				>
					{"Open (or press ⌘K)"}
				</Button>
				<CommandMenu isOpen={isOpen} onOpenChange={setIsOpen} shortcut="k">
					<CommandMenuSearch placeholder={"Type a command..."} />
					<CommandMenuList>
						<CommandMenuSection label={"Actions"}>
							<CommandMenuItem textValue={"New document"}>{"New document"}</CommandMenuItem>
							<CommandMenuItem textValue={"Open file"}>{"Open file"}</CommandMenuItem>
							<CommandMenuItem textValue={"Save"}>{"Save"}</CommandMenuItem>
						</CommandMenuSection>
					</CommandMenuList>
				</CommandMenu>
			</Fragment>
		);
	},
	async play({ canvasElement }) {
		const document = canvasElement.ownerDocument;
		const screen = within(document.body);

		/** Without a modifier it is just a letter. `fireEvent` returns if the browser continues. */
		await expect(fireEvent.keyDown(document.body, { key: "k" })).toBe(true);
		await expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

		/** Browsers use the same shortcut, for example for the address bar. */
		for (const modifier of ["ctrlKey", "metaKey"]) {
			await expect(fireEvent.keyDown(document.body, { key: "k", [modifier]: true })).toBe(false);
			await expect(await screen.findByRole("dialog")).toBeInTheDocument();

			await userEvent.keyboard("{Escape}");
			await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
		}
	},
};

export const EscapeButton: Story = {
	...WithShortcut,
	async play({ canvas, canvasElement }) {
		const screen = within(canvasElement.ownerDocument.body);

		await userEvent.click(canvas.getByRole("button"));
		await userEvent.type(await screen.findByRole("searchbox"), "save");

		/** The name must contain the visible text, and say what the button does. */
		const button = screen.getByText("Esc");
		await expect(button).toHaveAccessibleName("Close (Esc)");

		await userEvent.click(button);
		await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
	},
};
