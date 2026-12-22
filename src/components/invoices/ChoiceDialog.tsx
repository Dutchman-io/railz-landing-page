"use client";

import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

export interface Choice {
  label: string;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
}

export interface DialogSpec {
  title: string;
  body?: string;
  /** In order, top to bottom. One without onClick just closes. */
  choices: Choice[];
}

/**
 * The web stand-in for mobile's Alert.alert with buttons: a title, a line of
 * text and a stack of choices. Closing comes first, so a choice that opens
 * the next dialog (send, then "share the link?") replaces this one.
 */
export function ChoiceDialog({ spec, onClose }: { spec: DialogSpec | null; onClose: () => void }) {
  return (
    <Modal
      open={spec !== null}
      onClose={onClose}
      title={spec?.title}
      footer={spec?.choices.map((choice) => (
        <Button
          key={choice.label}
          variant={choice.variant ?? "primary"}
          block
          onClick={() => {
            onClose();
            choice.onClick?.();
          }}
        >
          {choice.label}
        </Button>
      ))}
    >
      {spec?.body ? <p className="text-muted">{spec.body}</p> : null}
    </Modal>
  );
}
