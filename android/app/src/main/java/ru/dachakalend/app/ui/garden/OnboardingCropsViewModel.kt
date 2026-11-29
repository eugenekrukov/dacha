package ru.dachakalend.app.ui.garden

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import ru.dachakalend.app.billing.SubscriptionManager
import ru.dachakalend.app.data.model.Crop
import ru.dachakalend.app.data.model.CreatePlantingRequest
import ru.dachakalend.app.data.local.TokenStorage
import ru.dachakalend.app.data.repository.CropsRepository
import ru.dachakalend.app.data.repository.PlantingsRepository
import ru.dachakalend.app.data.repository.Result
import java.time.LocalDate
import javax.inject.Inject

data class OnboardingCropsUiState(
    val crops: List<Crop> = emptyList(),
    val selected: Set<Int> = emptySet(),
    val isLoading: Boolean = false,
    val isSaving: Boolean = false,
    val done: Boolean = false,
    val error: String? = null,
    // Сколько культур можно выбрать на free-тарифе; null — «Про»/промо, лимита нет.
    val limit: Int? = 3,
    // Сколько посадок не создалось из-за free-лимита (сервер вернул 402) — показываем
    // предложение перейти на Про вместо того, чтобы тихо потерять выбор пользователя.
    val skippedForPaywall: Int = 0
)

@HiltViewModel
class OnboardingCropsViewModel @Inject constructor(
    private val cropsRepository: CropsRepository,
    private val plantingsRepository: PlantingsRepository,
    private val tokenStorage: TokenStorage,
    private val subscriptionManager: SubscriptionManager
) : ViewModel() {

    private val _uiState = MutableStateFlow(OnboardingCropsUiState())
    val uiState: StateFlow<OnboardingCropsUiState> = _uiState.asStateFlow()

    init {
        // ponytail: пока статус не загружен (или нет сети) считаем тариф бесплатным — подписчик
        // в этом случае добавит остальные культуры позже, из «Посадок».
        viewModelScope.launch {
            subscriptionManager.status.collect { status ->
                _uiState.value = _uiState.value.copy(
                    limit = if (status.isAccessAllowed) null else status.plantingsLimit
                )
            }
        }
        viewModelScope.launch { subscriptionManager.refresh() }
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true)
            when (val result = cropsRepository.getCrops()) {
                is Result.Success -> _uiState.value = _uiState.value.copy(
                    crops = result.data,
                    isLoading = false
                )
                is Result.Error   -> _uiState.value = _uiState.value.copy(error = result.message, isLoading = false)
                is Result.Loading -> Unit
            }
        }
    }

    /** false — культура сверх free-лимита, не выбрана: экран предлагает «Про» до сохранения. */
    fun toggleCrop(cropId: Int): Boolean {
        val current = _uiState.value.selected
        val limit = _uiState.value.limit
        if (cropId !in current && limit != null && current.size >= limit) return false
        _uiState.value = _uiState.value.copy(
            selected = if (cropId in current) current - cropId else current + cropId
        )
        return true
    }

    fun skip() {
        _uiState.value = _uiState.value.copy(done = true)
    }

    fun addSelected() {
        val selected = _uiState.value.selected
        if (selected.isEmpty()) {
            _uiState.value = _uiState.value.copy(done = true)
            return
        }
        val gardenId = tokenStorage.getGardenId()
        if (gardenId == -1) {
            _uiState.value = _uiState.value.copy(done = true)
            return
        }
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSaving = true)
            val today = LocalDate.now().toString()
            var skippedForPaywall = 0
            for ((index, cropId) in selected.withIndex()) {
                val result = plantingsRepository.createPlanting(
                    CreatePlantingRequest(
                        cropId = cropId,
                        gardenId = gardenId,
                        sownAt = today
                    )
                )
                // Лимит исчерпан — остальные запросы сервер тоже отклонит, не шлём их.
                if (result is Result.Error && result.isSubscriptionRequired) {
                    skippedForPaywall = selected.size - index
                    break
                }
            }
            // Даты выставлены = сегодня без явного выбора — попросим пользователя проверить их
            // на экране «Посадки» (баннер-подсказка).
            tokenStorage.setPlantingDatesNeedCheck(true)
            _uiState.value = _uiState.value.copy(isSaving = false, done = true, skippedForPaywall = skippedForPaywall)
        }
    }
}
