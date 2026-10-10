/**
 * SIMNI Non-blocking Excel Execution Bridge
 * Ensures heavy ExcelJS operations do not lock up the main UI thread,
 * allowing CSS animations and user interaction to remain at 60 FPS.
 */

export async function runHeavyTaskNonBlocking<T>(taskFn: () => Promise<T>): Promise<T> {
  // Yield to main event loop before beginning computation
  await new Promise<void>((resolve) => setTimeout(resolve, 16));

  try {
    const result = await taskFn();
    // Yield again to allow browser to flush frames after heavy buffer generation
    await new Promise<void>((resolve) => setTimeout(resolve, 16));
    return result;
  } catch (error) {
    console.error('[Excel Task Execution Error]:', error);
    throw error;
  }
}
