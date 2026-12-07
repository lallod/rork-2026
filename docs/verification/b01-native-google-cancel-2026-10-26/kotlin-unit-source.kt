import kotlinx.coroutines.*

class Intent(val action: String, val categories: Set<String> = emptySet()) {
  fun hasCategory(category: String) = categories.contains(category)
  companion object { const val ACTION_MAIN = "android.intent.action.MAIN"; const val CATEGORY_LAUNCHER = "android.intent.category.LAUNCHER" }
}
open class BaseActivityEventListener { open fun onNewIntent(intent: Intent) {} }
class TestContext {
  val listeners = mutableSetOf<BaseActivityEventListener>()
  var added = 0; var removed = 0
  fun addActivityEventListener(listener: BaseActivityEventListener) { listeners.add(listener); added++ }
  fun removeActivityEventListener(listener: BaseActivityEventListener) { check(listeners.remove(listener)); removed++ }
  fun emit(intent: Intent) { listeners.toList().forEach { it.onNewIntent(intent) } }
}
class GetCredentialCancellationException(message: String) : Exception(message)
class Manager {
  val result = CompletableDeferred<String>(); val started = CompletableDeferred<Unit>(); val finished = CompletableDeferred<Unit>()
  suspend fun getCredential(activity: Unit, request: Unit): String {
    started.complete(Unit)
    try { return result.await() } finally { finished.complete(Unit) }
  }
}
class Fixture {
  val context = TestContext(); val credentialManager = Manager(); val activity = Unit; val request = Unit
  fun requireContext() = context
  suspend fun attempt(): String {
    try { return coroutineScope {
            val context = requireContext()
            val pendingCredential = async(start = CoroutineStart.LAZY) {
              credentialManager.getCredential(activity, request)
            }
            val listener = object : BaseActivityEventListener() {
              override fun onNewIntent(intent: Intent) {
                // A singleTask launcher return removes the provider activity without a result.
                if (intent.action == Intent.ACTION_MAIN && intent.hasCategory(Intent.CATEGORY_LAUNCHER)) {
                  pendingCredential.cancel()
                }
              }
            }
            context.addActivityEventListener(listener)
            try {
              pendingCredential.await()
            } catch (error: CancellationException) {
              currentCoroutineContext().ensureActive()
              throw GetCredentialCancellationException("Google sign-in dismissed on launcher return.")
            } finally {
              context.removeActivityEventListener(listener)
              pendingCredential.cancel()
            }
          } }
    catch (error: GetCredentialCancellationException) { return "CANCELLED" }
  }
  fun clean() { check(context.added == 1); check(context.removed == 1); check(context.listeners.isEmpty()); check(credentialManager.finished.isCompleted) }
}
val launcher = Intent(Intent.ACTION_MAIN, setOf(Intent.CATEGORY_LAUNCHER))
fun main() = runBlocking {
  suspend fun test(name: String, action: suspend CoroutineScope.() -> Unit) {
    supervisorScope { withTimeout(4000) { action() } }; println("PASS " + name)
  }
  test("success preserved and listener removed") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    f.credentialManager.result.complete("credential"); check(p.await() == "credential"); f.clean()
  }
  test("SDK cancellation returns no credential") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    f.credentialManager.result.completeExceptionally(GetCredentialCancellationException("back")); check(p.await() == "CANCELLED"); f.clean()
  }
  test("provider failure is not hidden") {
    val f = Fixture(); val p = async { runCatching { f.attempt() } }; f.credentialManager.started.await()
    val error = IllegalStateException("provider unavailable"); f.credentialManager.result.completeExceptionally(error)
    check(p.await().exceptionOrNull() === error); f.clean()
  }
  for ((name, intent) in listOf("VIEW callback" to Intent("android.intent.action.VIEW"), "MAIN without launcher" to Intent(Intent.ACTION_MAIN), "launcher category without MAIN" to Intent("other", setOf(Intent.CATEGORY_LAUNCHER)))) {
    test(name + " does not cancel") {
      val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
      f.context.emit(intent); yield(); check(!p.isCompleted)
      f.credentialManager.result.complete("credential"); check(p.await() == "credential"); f.clean()
    }
  }
  test("background alone does not cancel provider handoff") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    delay(20); check(!p.isCompleted); f.credentialManager.result.complete("credential"); check(p.await() == "credential"); f.clean()
  }
  test("launcher return cancels actual request and rejects late result") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    f.context.emit(launcher); check(p.await() == "CANCELLED"); f.clean()
    f.credentialManager.result.complete("late credential"); check(p.await() == "CANCELLED")
  }
  test("repeated launcher events are idempotent") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    f.context.emit(launcher); f.context.emit(launcher); check(p.await() == "CANCELLED"); f.context.emit(launcher); f.clean()
  }
  test("parent cancellation stays cancellation") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    p.cancel(CancellationException("parent stopped")); p.join(); check(p.isCancelled); f.clean()
  }
  test("completed credential is not retroactively cancelled") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await()
    f.credentialManager.result.complete("credential"); check(p.await() == "credential"); f.context.emit(launcher); check(p.await() == "credential"); f.clean()
  }
  test("fresh attempt after launcher cancellation succeeds") {
    val f = Fixture(); val p = async { f.attempt() }; f.credentialManager.started.await(); f.context.emit(launcher); check(p.await() == "CANCELLED"); f.clean()
    val retry = Fixture(); val q = async { retry.attempt() }; retry.credentialManager.started.await(); retry.credentialManager.result.complete("retry credential"); check(q.await() == "retry credential"); retry.clean()
  }
}
