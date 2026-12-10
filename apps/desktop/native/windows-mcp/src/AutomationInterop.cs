using System.Runtime.InteropServices;
using System.Runtime.InteropServices.Marshalling;

namespace Oaos.WindowsMcp;

internal static class Com
{
    private static readonly StrategyBasedComWrappers Wrappers = new();

    [DllImport("ole32")] internal static extern int CoInitializeEx(nint reserved, uint flags);
    [DllImport("ole32")] internal static extern void CoUninitialize();
    [DllImport("ole32")] private static extern int CoCreateInstance(in Guid clsid, nint outer, uint context, in Guid iid, out nint value);

    internal static T Create<T>(Guid clsid, Guid iid, uint context = 1) where T : class
    {
        Marshal.ThrowExceptionForHR(CoCreateInstance(in clsid, 0, context, in iid, out nint value));
        return Wrap<T>(value) ?? throw Refusal.Unavailable();
    }

    internal static T? Wrap<T>(nint value) where T : class
    {
        if (value == 0) return null;
        try { return (T)Wrappers.GetOrCreateObjectForComInstance(value, CreateObjectFlags.None); }
        finally { Marshal.Release(value); }
    }

    internal static string TakeBstr(nint value)
    {
        if (value == 0) return "";
        try { return Marshal.PtrToStringBSTR(value); }
        finally { Marshal.FreeBSTR(value); }
    }

    internal static string TakeString(nint value)
    {
        if (value == 0) return "";
        try { return Marshal.PtrToStringUni(value) ?? ""; }
        finally { Marshal.FreeCoTaskMem(value); }
    }
}

// Unused methods reserve their documented vtable slots and are never called.
[GeneratedComInterface, Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee")]
internal partial interface IAutomation
{
    void CompareElements(IElement a, IElement b, out int same);
    void UnusedCompareRuntimeIds();
    void UnusedGetRootElement();
    void ElementFromHandle(nint hwnd, out nint value);
    void ElementFromPoint(Point point, out nint value);
    void GetFocusedElement(out nint value);
    void UnusedRootCache();
    void UnusedHandleCache();
    void UnusedPointCache();
    void UnusedFocusCache();
    void UnusedCreateTreeWalker();
    void GetControlViewWalker(out nint value);
    void UnusedContentViewWalker();
    void GetRawViewWalker(out nint value);
    void UnusedRawViewCondition();
    void UnusedControlViewCondition();
    void UnusedContentViewCondition();
    void UnusedCreateCacheRequest();
    void UnusedCreateTrueCondition();
    void UnusedCreateFalseCondition();
    void UnusedCreatePropertyCondition();
    void UnusedCreatePropertyConditionEx();
    void UnusedCreateAndCondition();
    void UnusedCreateAndConditionFromArray();
    void UnusedCreateAndConditionFromNativeArray();
    void UnusedCreateOrCondition();
    void UnusedCreateOrConditionFromArray();
    void UnusedCreateOrConditionFromNativeArray();
    void UnusedCreateNotCondition();
    void UnusedAddAutomationEventHandler();
    void UnusedRemoveAutomationEventHandler();
    void UnusedAddPropertyChangedEventHandlerNativeArray();
    void UnusedAddPropertyChangedEventHandler();
    void UnusedRemovePropertyChangedEventHandler();
    void UnusedAddStructureChangedEventHandler();
    void UnusedRemoveStructureChangedEventHandler();
    void UnusedAddFocusChangedEventHandler();
    void UnusedRemoveFocusChangedEventHandler();
    void UnusedRemoveAllEventHandlers();
    void UnusedIntNativeArrayToSafeArray();
    void UnusedIntSafeArrayToNativeArray();
    void UnusedRectToVariant();
    void UnusedVariantToRect();
    void UnusedSafeArrayToRectNativeArray();
    void UnusedCreateProxyFactoryEntry();
    void UnusedProxyFactoryMapping();
    void UnusedGetPropertyProgrammaticName();
    void UnusedGetPatternProgrammaticName();
    void UnusedPollForPotentialSupportedPatterns();
    void UnusedPollForPotentialSupportedProperties();
    void UnusedCheckNotSupported();
    void UnusedReservedNotSupportedValue();
    void UnusedReservedMixedAttributeValue();
    void UnusedElementFromIAccessible();
    void UnusedElementFromIAccessibleBuildCache();
}

[GeneratedComInterface, Guid("34723aff-0c9d-49d0-9896-7ab52df8cd8a")]
internal partial interface IAutomation2 : IAutomation
{
    void UnusedAutoSetFocus();
    void UnusedPutAutoSetFocus();
    void UnusedConnectionTimeout();
    void SetConnectionTimeout(uint milliseconds);
    void UnusedTransactionTimeout();
    void SetTransactionTimeout(uint milliseconds);
}

[GeneratedComInterface, Guid("4042c624-389c-4afc-a630-9df854a541fc")]
internal partial interface ITreeWalker
{
    void GetParentElement(IElement element, out nint value);
    void GetFirstChildElement(IElement element, out nint value);
    void UnusedGetLastChild();
    void GetNextSiblingElement(IElement element, out nint value);
}

[GeneratedComInterface, Guid("d22108aa-8ac5-49a5-837b-37bbb3d7591e")]
internal partial interface IElement
{
    void SetFocus();
    void UnusedRuntimeId();
    void UnusedFindFirst();
    void UnusedFindAll();
    void UnusedFindFirstBuildCache();
    void UnusedFindAllBuildCache();
    void UnusedBuildUpdatedCache();
    void UnusedCurrentPropertyValue();
    void UnusedCurrentPropertyValueEx();
    void UnusedCachedPropertyValue();
    void UnusedCachedPropertyValueEx();
    [PreserveSig] int GetCurrentPatternAs(int pattern, in Guid iid, out nint value);
    void UnusedCachedPatternAs();
    void UnusedCurrentPattern();
    void UnusedCachedPattern();
    void UnusedCachedParent();
    void UnusedCachedChildren();
    void GetProcessId(out int value);
    void GetControlType(out int value);
    void UnusedLocalizedControlType();
    void GetName(out nint bstr);
    void UnusedAcceleratorKey();
    void UnusedAccessKey();
    void GetHasKeyboardFocus(out int value);
    void GetIsKeyboardFocusable(out int value);
    void GetIsEnabled(out int value);
    void GetAutomationId(out nint bstr);
    void UnusedClassName();
    void UnusedHelpText();
    void UnusedCulture();
    void UnusedIsControlElement();
    void UnusedIsContentElement();
    void GetIsPassword(out int value);
    void GetNativeWindowHandle(out nint value);
    void GetItemType(out nint bstr);
    void GetIsOffscreen(out int value);
    void UnusedOrientation();
    void UnusedFrameworkId();
    void UnusedRequiredForForm();
    void UnusedItemStatus();
    void GetBoundingRectangle(out Rect value);
}

[GeneratedComInterface, Guid("fb377fbe-8ea6-46d5-9c73-6499642d3059")]
internal partial interface IInvokePattern { void Invoke(); }

[GeneratedComInterface, Guid("414c3cdc-856b-4f5b-8538-3131c6302550")]
internal partial interface IGridPattern
{
    void GetItem(int row, int column, out nint element);
    void GetRowCount(out int rows);
    void GetColumnCount(out int columns);
}

[GeneratedComInterface, Guid("0faef453-9208-43ef-bbb2-3b485177864f")]
internal partial interface IWindowPattern { void Close(); }

[GeneratedComInterface, Guid("a94cd8b1-0844-4cd6-9d2d-640537ab39e9")]
internal partial interface IValuePattern
{
    void SetValue(nint value);
    void GetCurrentValue(out nint bstr);
    void GetIsReadOnly(out int value);
}

[GeneratedComInterface, Guid("32eba289-3583-42c9-9c59-3b6d9a1e9b6a")]
internal partial interface ITextPattern
{
    void UnusedRangeFromPoint();
    void UnusedRangeFromChild();
    void UnusedGetSelection();
    void UnusedGetVisibleRanges();
    void GetDocumentRange(out nint value);
}

internal enum TextRangeEndpoint { Start, End }

[GeneratedComInterface, Guid("a543cc6a-f4ae-494b-8239-c814481187a8")]
internal partial interface ITextRange
{
    void UnusedClone();
    void UnusedCompare();
    void UnusedCompareEndpoints();
    void UnusedExpandToEnclosingUnit();
    void UnusedFindAttribute();
    void UnusedFindText();
    void UnusedGetAttributeValue();
    void UnusedGetBoundingRectangles();
    void UnusedGetEnclosingElement();
    void UnusedGetText();
    void UnusedMove();
    void UnusedMoveEndpointByUnit();
    void MoveEndpointByRange(TextRangeEndpoint endpoint, ITextRange range, TextRangeEndpoint targetEndpoint);
    void Select();
}

[GeneratedComInterface, Guid("94cf8058-9b8d-4ab9-8bfd-4cd0a33c8c70")]
internal partial interface ITogglePattern
{
    void Toggle();
    void GetState(out int value);
}

[GeneratedComInterface, Guid("a8efa66a-0fda-421a-9194-38021f3578ea")]
internal partial interface ISelectionPattern
{
    void Select();
    void UnusedAddToSelection();
    void UnusedRemoveFromSelection();
    void GetIsSelected(out int value);
}

[GeneratedComInterface, Guid("619be086-1f4e-4ee4-bafa-210128738730")]
internal partial interface IExpandPattern
{
    void Expand();
    void Collapse();
    void GetState(out int value);
}

[GeneratedComInterface, Guid("88f4d42a-e881-459d-a77c-73bbbb7e02dc")]
internal partial interface IScrollPattern
{
    void Scroll(int horizontal, int vertical);
    void UnusedSetScrollPercent();
    void UnusedHorizontalScrollPercent();
    void UnusedVerticalScrollPercent();
    void UnusedHorizontalViewSize();
    void UnusedVerticalViewSize();
    void GetHorizontallyScrollable(out int value);
    void GetVerticallyScrollable(out int value);
}

[GeneratedComInterface, Guid("828055ad-355b-4435-86d5-3b51c14a9b1b")]
internal partial interface ILegacyAccessiblePattern
{
    void UnusedSelect();
    void UnusedDefaultAction();
    void UnusedSetValue();
    void UnusedChildId();
    void UnusedName();
    void UnusedValue();
    void UnusedDescription();
    void UnusedRole();
    void GetState(out uint state);
}
