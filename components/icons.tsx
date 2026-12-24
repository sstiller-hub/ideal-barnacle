"use client"

import type { ComponentType, SVGProps } from "react"
import {
  Calendar,
  Camera,
  Check,
  CheckCircle,
  ClockRotateRight,
  ControlSlider,
  Copy,
  Database,
  EditPencil,
  Gym,
  HomeSimple,
  Menu,
  Minus,
  MinusCircle,
  NavArrowDown,
  NavArrowLeft,
  NavArrowRight,
  NumberedListLeft,
  Palette,
  Plus,
  Settings,
  ShareIos,
  SmartphoneDevice,
  ThumbsDown,
  ThumbsUp,
  Trash,
  Upload,
  WarningCircle,
  Xmark,
  XmarkCircle,
} from "iconoir-react"

// Every icon in Akt, named for its job. The set is Iconoir; never use Google's
// icons. Import from here and not from a library, so the set can be changed in
// one place.

export type IconProps = SVGProps<SVGSVGElement> & { size?: number | string }

function icon(Glyph: ComponentType<SVGProps<SVGSVGElement>>) {
  return function Icon({ size = 24, className, strokeWidth = 2, ...props }: IconProps) {
    // The button or row around an icon carries the name.
    return (
      <Glyph
        aria-hidden="true"
        width={size}
        height={size}
        strokeWidth={strokeWidth}
        className={className ? `akt-icon ${className}` : "akt-icon"}
        {...props}
      />
    )
  }
}

export const BackIcon = icon(NavArrowLeft)
export const ForwardIcon = icon(NavArrowRight)
export const ExpandIcon = icon(NavArrowDown)
export const CheckIcon = icon(Check)
export const CloseIcon = icon(Xmark)
export const PlusIcon = icon(Plus)
export const MinusIcon = icon(Minus)
export const RemoveIcon = icon(MinusCircle)
export const DeleteIcon = icon(Trash)
export const EditIcon = icon(EditPencil)
export const CopyIcon = icon(Copy)
export const ShareIcon = icon(ShareIos)
export const UploadIcon = icon(Upload)
export const CameraIcon = icon(Camera)

export const HomeIcon = icon(HomeSimple)
export const HistoryIcon = icon(ClockRotateRight)
export const SettingsIcon = icon(Settings)

export const OrderIcon = icon(NumberedListLeft)
export const DragIcon = icon(Menu)
export const OptionsIcon = icon(ControlSlider)
export const FeltGoodIcon = icon(ThumbsUp)
export const FeltRoughIcon = icon(ThumbsDown)

export const SuccessIcon = icon(CheckCircle)
export const ErrorIcon = icon(XmarkCircle)
export const WarningIcon = icon(WarningCircle)
export const CalendarIcon = icon(Calendar)
export const DataIcon = icon(Database)
export const TrainingIcon = icon(Gym)
export const AppearanceIcon = icon(Palette)
export const DeviceIcon = icon(SmartphoneDevice)
