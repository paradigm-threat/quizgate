package net.clevertree.quizgate;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;
import android.widget.FrameLayout;

import net.clevertree.quizgate.core.AskPagerPolicy;
import net.clevertree.quizgate.core.QuizLayoutPolicy;

/**
 * Fixed centering host with interactive horizontal ask carousel drag.
 * Finger-follows after horizontal slop; release under 50% snaps back; past 50%
 * (or a committing fling) settles onto the neighbor.
 */
public final class AskPagerView extends FrameLayout {
    private static final long SETTLE_MS = 160L;

    public interface Callback {
        boolean canDragForward();
        boolean canDragBack();
        /** Bind lightweight peek UI for the neighbor before/during drag. */
        void onPreparePeek(boolean towardNext);
        void onCommitForward();
        void onCommitPrev();
        void onCancelSwipe();
    }

    private final int touchSlop;
    private final DecelerateInterpolator settleInterp = new DecelerateInterpolator();

    private int topReservePx;
    private int bottomReservePx;

    private Callback callback;
    private View currentPage;
    private View peekPage;

    private float dragX;
    private float downX;
    private float downY;
    private float lastX;
    private boolean dragging;
    private boolean settling;
    private Boolean towardNext; // null until direction locked
    private boolean forwardArmed = true;
    private VelocityTracker velocityTracker;
    private ValueAnimator settleAnim;

    public AskPagerView(Context context) {
        this(context, null);
    }

    public AskPagerView(Context context, AttributeSet attrs) {
        this(context, attrs, 0);
    }

    public AskPagerView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        setClipChildren(false);
        setClipToPadding(false);
        setPadding(0, 0, 0, 0);
        touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
    }

    public void setCallback(Callback callback) {
        this.callback = callback;
    }

    public void setPages(View current, View peek) {
        this.currentPage = current;
        this.peekPage = peek;
        if (peek != null) {
            peek.setVisibility(INVISIBLE);
            peek.setClickable(false);
            peek.setFocusable(false);
        }
        resetTranslations();
    }

    /** When false, forward (next) drag/commit is blocked; back still allowed. */
    public void setForwardArmed(boolean armed) {
        this.forwardArmed = armed;
    }

    public boolean isForwardArmed() {
        return forwardArmed;
    }

    public boolean isGestureBusy() {
        return dragging || settling;
    }

    public void setEdgeReservesPx(int topPx, int bottomPx) {
        int t = Math.max(0, topPx);
        int b = Math.max(0, bottomPx);
        if (t == topReservePx && b == bottomReservePx) return;
        topReservePx = t;
        bottomReservePx = b;
        requestLayout();
    }

    /** Re-center after chrome/size changes (legacy name kept for QuizActivity). */
    public void resetPan(boolean animate) {
        cancelSettle();
        dragX = 0f;
        resetTranslations();
        if (peekPage != null) peekPage.setVisibility(INVISIBLE);
        requestLayout();
    }

    /** Programmatic page change (arrow taps): animate then invoke commit. */
    public void animateCommit(boolean next, Runnable after) {
        if (settling || dragging || getWidth() <= 0) {
            if (after != null) after.run();
            return;
        }
        if (next && (!forwardArmed || callback == null || !callback.canDragForward())) {
            return;
        }
        if (!next && (callback == null || !callback.canDragBack())) {
            return;
        }
        towardNext = next;
        if (callback != null) callback.onPreparePeek(next);
        showPeekForDirection(next);
        float target = next ? -getWidth() : getWidth();
        animateTo(target, true, after);
    }

    @Override
    protected void onFinishInflate() {
        super.onFinishInflate();
        // Default wiring: first child = current quiz panel, second = peek (optional).
        if (getChildCount() >= 1 && currentPage == null) {
            currentPage = getChildAt(0);
        }
        if (getChildCount() >= 2 && peekPage == null) {
            peekPage = getChildAt(1);
            peekPage.setVisibility(INVISIBLE);
        }
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int w = MeasureSpec.getSize(widthMeasureSpec);
        int h = MeasureSpec.getSize(heightMeasureSpec);
        setMeasuredDimension(w, h);
        int childWSpec = MeasureSpec.makeMeasureSpec(Math.max(0, w), MeasureSpec.EXACTLY);
        int childHSpec = MeasureSpec.makeMeasureSpec(Math.max(0, h), MeasureSpec.AT_MOST);
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            child.measure(childWSpec, childHSpec);
        }
    }

    @Override
    protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        final int w = right - left;
        final int h = bottom - top;
        layoutChildCentered(currentPage, w, h);
        layoutChildCentered(peekPage, w, h);
        applyDragTranslations();
    }

    private void layoutChildCentered(View child, int w, int h) {
        if (child == null || child.getVisibility() == GONE) return;
        int cw = child.getMeasuredWidth();
        int ch = child.getMeasuredHeight();
        int childLeft = QuizLayoutPolicy.initialChildLeft(w, cw);
        int childTop = QuizLayoutPolicy.initialChildTop(h, ch, topReservePx, bottomReservePx);
        child.layout(childLeft, childTop, childLeft + cw, childTop + ch);
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent ev) {
        if (settling || callback == null) return false;
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                cancelSettle();
                downX = lastX = ev.getX();
                downY = ev.getY();
                dragging = false;
                towardNext = null;
                ensureVelocity(ev);
                break;
            case MotionEvent.ACTION_MOVE: {
                ensureVelocity(ev);
                float dx = ev.getX() - downX;
                float dy = ev.getY() - downY;
                if (!dragging && Math.abs(dx) > touchSlop && Math.abs(dx) > Math.abs(dy)) {
                    boolean next = dx < 0;
                    if (next && (!forwardArmed || !callback.canDragForward())) return false;
                    if (!next && !callback.canDragBack()) return false;
                    dragging = true;
                    towardNext = next;
                    lastX = ev.getX();
                    getParent().requestDisallowInterceptTouchEvent(true);
                    callback.onPreparePeek(next);
                    showPeekForDirection(next);
                    return true;
                }
                break;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                recycleVelocity();
                dragging = false;
                towardNext = null;
                break;
            default:
                break;
        }
        return false;
    }

    @Override
    public boolean onTouchEvent(MotionEvent ev) {
        if (settling) return true;
        ensureVelocity(ev);
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = lastX = ev.getX();
                downY = ev.getY();
                dragging = false;
                towardNext = null;
                return true;
            case MotionEvent.ACTION_MOVE: {
                float x = ev.getX();
                float y = ev.getY();
                if (!dragging) {
                    float dx = x - downX;
                    float dy = y - downY;
                    if (Math.abs(dx) > touchSlop && Math.abs(dx) > Math.abs(dy)) {
                        boolean next = dx < 0;
                        if (callback == null) return false;
                        if (next && (!forwardArmed || !callback.canDragForward())) return false;
                        if (!next && !callback.canDragBack()) return false;
                        dragging = true;
                        towardNext = next;
                        getParent().requestDisallowInterceptTouchEvent(true);
                        callback.onPreparePeek(next);
                        showPeekForDirection(next);
                    } else {
                        return true;
                    }
                }
                if (dragging) {
                    float dx = x - lastX;
                    dragX += dx;
                    // Clamp to one page in the locked direction (allow slight rubber).
                    float max = getWidth();
                    if (Boolean.TRUE.equals(towardNext)) {
                        dragX = Math.max(-max, Math.min(0f, dragX));
                    } else if (Boolean.FALSE.equals(towardNext)) {
                        dragX = Math.min(max, Math.max(0f, dragX));
                    }
                    applyDragTranslations();
                    lastX = x;
                }
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                if (!dragging) {
                    recycleVelocity();
                    return true;
                }
                float vx = 0f;
                if (velocityTracker != null) {
                    velocityTracker.computeCurrentVelocity(1000);
                    vx = velocityTracker.getXVelocity();
                }
                boolean next = Boolean.TRUE.equals(towardNext);
                boolean commit = AskPagerPolicy.shouldCommit(dragX, getWidth(), vx, next);
                dragging = false;
                recycleVelocity();
                if (commit) {
                    float target = next ? -getWidth() : getWidth();
                    animateTo(target, true, null);
                } else {
                    animateTo(0f, false, null);
                }
                return true;
            }
            default:
                return dragging;
        }
    }

    private void showPeekForDirection(boolean next) {
        if (peekPage == null) return;
        peekPage.setVisibility(VISIBLE);
        applyDragTranslations();
    }

    private void applyDragTranslations() {
        int w = getWidth();
        if (currentPage != null) {
            currentPage.setTranslationX(dragX);
        }
        if (peekPage != null && peekPage.getVisibility() == VISIBLE) {
            // Next comes from the right; prev from the left.
            float peekBase = Boolean.FALSE.equals(towardNext) ? -w : w;
            if (towardNext == null) {
                peekBase = dragX < 0 ? w : -w;
            }
            peekPage.setTranslationX(peekBase + dragX);
        }
    }

    private void resetTranslations() {
        if (currentPage != null) {
            currentPage.setTranslationX(0f);
            currentPage.setTranslationY(0f);
        }
        if (peekPage != null) {
            peekPage.setTranslationX(0f);
            peekPage.setTranslationY(0f);
        }
        dragX = 0f;
    }

    private void animateTo(float targetX, boolean commit, Runnable after) {
        cancelSettle();
        settling = true;
        final float from = dragX;
        final boolean next = Boolean.TRUE.equals(towardNext);
        settleAnim = ValueAnimator.ofFloat(0f, 1f);
        settleAnim.setDuration(SETTLE_MS);
        settleAnim.setInterpolator(settleInterp);
        settleAnim.addUpdateListener(a -> {
            float f = (Float) a.getAnimatedValue();
            dragX = from + (targetX - from) * f;
            applyDragTranslations();
        });
        settleAnim.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                settleAnim = null;
                settling = false;
                dragX = 0f;
                towardNext = null;
                if (peekPage != null) peekPage.setVisibility(INVISIBLE);
                resetTranslations();
                if (commit && callback != null) {
                    if (next) callback.onCommitForward();
                    else callback.onCommitPrev();
                } else if (!commit && callback != null) {
                    callback.onCancelSwipe();
                }
                if (after != null) after.run();
            }
        });
        settleAnim.start();
    }

    private void cancelSettle() {
        if (settleAnim != null) {
            settleAnim.cancel();
            settleAnim = null;
        }
        settling = false;
    }

    private void ensureVelocity(MotionEvent ev) {
        if (velocityTracker == null) {
            velocityTracker = VelocityTracker.obtain();
        }
        velocityTracker.addMovement(ev);
    }

    private void recycleVelocity() {
        if (velocityTracker != null) {
            velocityTracker.recycle();
            velocityTracker = null;
        }
    }
}
