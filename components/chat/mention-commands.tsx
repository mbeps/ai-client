"use client";

import {
  Bot,
  BrainCircuit,
  Database,
  Paperclip,
  SquareTerminal,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  isActionItem,
  isAssistantItem,
  isAttachmentItem,
  isKnowledgebaseItem,
  isPromptItem,
  isSkillItem,
} from "@/hooks/chat/mention-item-guards";
import { cn } from "@/lib/utils";
import type { Agent } from "@/types/agent/agent";
import type {
  MentionItem,
  MentionTrigger,
  MentionTypeFilter,
} from "@/types/hooks/chat/use-mention-commands";

/**
 * Represents mention commands props.
 *
 * @author Maruf Bepary
 */
interface MentionCommandsProps {
  items: MentionItem[];
  trigger: MentionTrigger;
  typeFilter?: MentionTypeFilter | null;
  selectedIndex: number;
  onSelect: (item: MentionItem) => void;
  onClose: () => void;
  className?: string;
}

/**
 * Renders a single selectable row inside the `@`-mention command popover.
 */
function MentionCommandRow({
  item,
  isSelected,
  onSelect,
  className,
  children,
}: {
  item: MentionItem;
  isSelected: boolean;
  onSelect: (item: MentionItem) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <CommandItem
      value={item.id}
      onSelect={() => onSelect(item)}
      className={cn(
        className ?? "flex items-center gap-2 px-3 py-2",
        isSelected && "bg-accent text-accent-foreground",
      )}
    >
      {children}
    </CommandItem>
  );
}

/**
 * Dropdown menu for unified slash commands (`/`) covering skills, prompts, assistants, and knowledgebases.
 * Separates each category into its own distinct group.
 *
 * @author Maruf Bepary
 */
export function MentionCommands({
  items,
  trigger,
  typeFilter,
  selectedIndex,
  onSelect,
  className,
}: MentionCommandsProps) {
  if (!trigger) return null;

  const actionItems = items.filter(isActionItem);
  const skillItems = items.filter(isSkillItem);
  const promptItems = items.filter(isPromptItem);
  const assistantItems = items.filter(isAssistantItem);
  const knowledgebaseItems = items.filter(isKnowledgebaseItem);
  const attachmentItems = items.filter(isAttachmentItem);

  const getEmptyMessage = () => {
    switch (typeFilter) {
      case "action":
        return "actions";
      case "skill":
        return "skills";
      case "prompt":
        return "prompts";
      case "agent":
        return "assistants";
      case "knowledgebase":
        return "knowledgebases";
      case "attachment":
        return "attachments";
      default:
        return "items";
    }
  };

  return (
    <div
      className={cn(
        "fade-in-0 zoom-in-95 animate-in bg-popover text-popover-foreground z-50 w-[380px] overflow-hidden rounded-md border shadow-md",
        className,
      )}
    >
      <Command
        className="h-auto"
        value={items[selectedIndex]?.id}
        shouldFilter={false}
      >
        <CommandList className="max-h-[300px]">
          <CommandEmpty>No {getEmptyMessage()} found.</CommandEmpty>

          {skillItems.length > 0 && (
            <CommandGroup
              heading={
                <div className="flex items-center gap-1.5">
                  <BrainCircuit className="h-3.5 w-3.5" />
                  <span>Skills</span>
                </div>
              }
            >
              {skillItems.map((item) => (
                <MentionCommandRow
                  key={item.id}
                  item={item}
                  isSelected={items.indexOf(item) === selectedIndex}
                  onSelect={onSelect}
                >
                  <div className="flex w-full items-center justify-between overflow-hidden">
                    <span className="truncate font-medium">
                      {item.displayName || item.name}
                    </span>
                    <span className="bg-muted text-muted-foreground ml-2 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]">
                      /{item.name}
                      {item.access && item.access.role !== "owner"
                        ? ` (from ${item.access.ownerName})`
                        : ""}
                    </span>
                  </div>
                </MentionCommandRow>
              ))}
            </CommandGroup>
          )}

          {promptItems.length > 0 && (
            <CommandGroup
              heading={
                <div className="flex items-center gap-1.5">
                  <SquareTerminal className="h-3.5 w-3.5" />
                  <span>Prompts</span>
                </div>
              }
            >
              {promptItems.map((item) => {
                const isMcp = "isMcp" in item && item.isMcp;
                return (
                  <MentionCommandRow
                    key={item.id}
                    item={item}
                    isSelected={items.indexOf(item) === selectedIndex}
                    onSelect={onSelect}
                  >
                    <div className="flex w-full items-center justify-between overflow-hidden">
                      <span className="truncate font-medium">
                        {isMcp
                          ? (item as { name?: string }).name
                          : (item as { title?: string }).title}
                      </span>
                      {!isMcp && (
                        <span className="bg-muted text-muted-foreground ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase">
                          {(item as { shortcut: string }).shortcut.startsWith(
                            "/",
                          )
                            ? (item as { shortcut: string }).shortcut
                            : `/${(item as { shortcut: string }).shortcut}`}
                          {"access" in item &&
                          item.access &&
                          item.access.role !== "owner"
                            ? ` (from ${item.access.ownerName})`
                            : ""}
                        </span>
                      )}
                      {isMcp && (
                        <Badge
                          variant="outline"
                          className="ml-2 h-4 max-w-[100px] truncate px-1 py-0 text-[10px] font-normal"
                        >
                          {(item as { sourceServer?: string }).sourceServer}
                        </Badge>
                      )}
                    </div>
                  </MentionCommandRow>
                );
              })}
            </CommandGroup>
          )}

          {assistantItems.length > 0 && (
            <CommandGroup
              heading={
                <div className="flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5" />
                  <span>Assistants</span>
                </div>
              }
            >
              {assistantItems.map((item) => (
                <MentionCommandRow
                  key={item.id}
                  item={item}
                  isSelected={items.indexOf(item) === selectedIndex}
                  onSelect={onSelect}
                >
                  <div className="flex w-full flex-col overflow-hidden">
                    <span className="truncate font-medium">
                      {(item as Agent).name}
                    </span>
                    {(item as Agent).description && (
                      <span className="text-muted-foreground truncate text-xs">
                        {(item as Agent).description}
                      </span>
                    )}
                  </div>
                </MentionCommandRow>
              ))}
            </CommandGroup>
          )}

          {knowledgebaseItems.length > 0 && (
            <CommandGroup
              heading={
                <div className="flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5" />
                  <span>Knowledgebases</span>
                </div>
              }
            >
              {knowledgebaseItems.map((item) => (
                <MentionCommandRow
                  key={item.id}
                  item={item}
                  isSelected={items.indexOf(item) === selectedIndex}
                  onSelect={onSelect}
                >
                  <div className="flex w-full flex-col overflow-hidden">
                    <span className="truncate font-medium">{item.name}</span>
                    {item.description && (
                      <span className="text-muted-foreground truncate text-xs">
                        {item.description}
                      </span>
                    )}
                    <span className="text-muted-foreground text-xs">
                      {item.documentCount} documents • {item.indexStatus}
                    </span>
                  </div>
                </MentionCommandRow>
              ))}
            </CommandGroup>
          )}
          {attachmentItems.length > 0 && (
            <CommandGroup
              heading={
                <div className="flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>Attachments</span>
                </div>
              }
            >
              {attachmentItems.map((item) => (
                <MentionCommandRow
                  key={item.id}
                  item={item}
                  isSelected={items.indexOf(item) === selectedIndex}
                  onSelect={onSelect}
                >
                  <div className="flex w-full items-center justify-between overflow-hidden">
                    <span className="truncate font-medium">{item.name}</span>
                    {item.source && (
                      <Badge
                        variant="outline"
                        className="ml-2 h-4 shrink-0 px-1 py-0 text-[10px] font-normal capitalize"
                      >
                        {item.source}
                      </Badge>
                    )}
                  </div>
                </MentionCommandRow>
              ))}
            </CommandGroup>
          )}

          {actionItems.length > 0 && (
            <CommandGroup
              heading={
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3 w-3" />
                  Actions
                </span>
              }
            >
              {actionItems.map((item) => (
                <MentionCommandRow
                  key={item.id}
                  item={item}
                  isSelected={items.indexOf(item) === selectedIndex}
                  onSelect={onSelect}
                  className="flex cursor-pointer items-center justify-between gap-2 px-2 py-1.5"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{item.title}</span>
                    <span className="text-muted-foreground truncate text-xs">
                      {item.description}
                    </span>
                  </div>
                  <span className="text-muted-foreground bg-muted shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]">
                    /{item.name}
                  </span>
                </MentionCommandRow>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </div>
  );
}
