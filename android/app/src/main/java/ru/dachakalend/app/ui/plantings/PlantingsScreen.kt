package ru.dachakalend.app.ui.plantings

import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.platform.LocalFocusManager
import ru.dachakalend.app.ui.common.DateField
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Spa
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import ru.dachakalend.app.data.local.TokenStorage
import ru.dachakalend.app.data.model.CropVariety
import ru.dachakalend.app.data.model.GardenBed
import ru.dachakalend.app.data.model.Planting
import ru.dachakalend.app.ui.actions.ActionLogBottomSheet
import ru.dachakalend.app.ui.actions.careTaskActionType
import ru.dachakalend.app.ui.actions.treatmentNote
import ru.dachakalend.app.ui.harvest.HarvestLogBottomSheet
import ru.dachakalend.app.ui.theme.NunitoFamily
import java.time.LocalDate
import java.time.format.DateTimeFormatter

val STAGE_LABELS = mapOf(
    "sowing"      to "Посеяно",
    "transplanted" to "Высажено в грунт",
    "growing"     to "Растёт",
    "flowering"   to "Цветёт",
    "harvesting"  to "Созревает",
    "done"        to "Завершено"
)

val STAGE_ORDER = listOf("sowing", "transplanted", "growing", "flowering", "harvesting", "done")

private fun formatIsoDate(iso: String): String = try {
    val date = java.time.OffsetDateTime.parse(iso)
    "%02d.%02d.%02d".format(date.dayOfMonth, date.monthValue, date.year % 100)
} catch (_: Exception) {
    try {
        val date = LocalDate.parse(iso.take(10))
        "%02d.%02d.%02d".format(date.dayOfMonth, date.monthValue, date.year % 100)
    } catch (_: Exception) { iso }
}

// ─── Screen ──────────────────────────────────────────────────────────────────

@Composable
fun PlantingsScreen(
    onAddCrop: () -> Unit,
    onCropDetail: (Int) -> Unit = {},
    onOpenCropDetail: (Int) -> Unit = onCropDetail,
    onOpenHarvest: () -> Unit = {},
    onOpenPlantingInfo: (Int) -> Unit = {},
    onOpenPaywall: () -> Unit = {},
    viewModel: PlantingsViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) viewModel.loadPlantings(silent = true)
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(state.successMessage) {
        state.successMessage?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.clearMessage()
        }
    }
    // Без этого эффекта ошибка createPlanting (в т.ч. 402 free-лимит 3 посадок) тихо
    // оседала в state.error — лист закрывался (confirmPlanting сбрасывает pendingCropId
    // сразу, не дожидаясь ответа), а пользователь не видел никакого сообщения
    // (жалоба владельца 2026-08-10). Для 402 (нет подписки/лимит) снекбар получает действие
    // «Перейти на Про» — иначе подсказка сообщает о лимите, но не даёт с этим ничего сделать
    // (пожелание владельца 2026-08-10).
    LaunchedEffect(state.error) {
        state.error?.let {
            val result = snackbarHostState.showSnackbar(
                message = it,
                actionLabel = if (state.errorIsSubscriptionRequired) "Перейти на Про" else null,
                duration = if (state.errorIsSubscriptionRequired) SnackbarDuration.Long else SnackbarDuration.Short
            )
            if (result == SnackbarResult.ActionPerformed) onOpenPaywall()
            viewModel.clearMessage()
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        // Внешний Scaffold (MainActivity) уже отступает под нав-бар; не добавляем инсет повторно,
        // иначе снизу появляется пустой отступ.
        contentWindowInsets = WindowInsets(0),
        floatingActionButton = {
            FloatingActionButton(
                onClick = onAddCrop,
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = Color.White
            ) {
                Icon(Icons.Default.Add, contentDescription = "Добавить посадку")
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        when {
            state.isLoading -> Box(
                Modifier.fillMaxSize().padding(padding),
                contentAlignment = Alignment.Center
            ) { CircularProgressIndicator(color = MaterialTheme.colorScheme.primary) }

            state.plantings.isEmpty() -> Box(
                Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background)
                    .padding(padding),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        "Посадок пока нет",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.Black,
                        fontSize = 18.sp,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Нажмите + чтобы добавить первую культуру",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            else -> LazyColumn(
                modifier = Modifier
                    .background(MaterialTheme.colorScheme.background)
                    .padding(padding),
                contentPadding = PaddingValues(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.background)
                            .padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            "Посадки",
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 28.sp,
                            color = MaterialTheme.colorScheme.onBackground
                        )
                        TextButton(onClick = onOpenHarvest) {
                            Icon(
                                Icons.Default.Spa,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                "Урожай",
                                fontFamily = NunitoFamily,
                                fontWeight = FontWeight.Black,
                                softWrap = false
                            )
                        }
                    }
                }
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item {
                            FilterChip(
                                selected = state.stageFilter == null,
                                onClick = { viewModel.setStageFilter(null) },
                                shape = RoundedCornerShape(100.dp),
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                                    selectedLabelColor = Color.White
                                ),
                                label = {
                                    Text(
                                        "Все",
                                        fontFamily = NunitoFamily,
                                        fontWeight = FontWeight.Bold,
                                        softWrap = false
                                    )
                                }
                            )
                        }
                        items(STAGE_ORDER.dropLast(1)) { stage ->
                            FilterChip(
                                selected = state.stageFilter == stage,
                                onClick = {
                                    viewModel.setStageFilter(if (state.stageFilter == stage) null else stage)
                                },
                                shape = RoundedCornerShape(100.dp),
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                                    selectedLabelColor = Color.White
                                ),
                                label = {
                                    Text(
                                        STAGE_LABELS[stage] ?: stage,
                                        fontFamily = NunitoFamily,
                                        fontWeight = FontWeight.Bold,
                                        softWrap = false
                                    )
                                }
                            )
                        }
                        // Архив завершённых сезонов — отдельный чип, только если есть что показывать
                        if (state.hasArchived) {
                            item {
                                FilterChip(
                                    selected = state.stageFilter == "done",
                                    onClick = {
                                        viewModel.setStageFilter(if (state.stageFilter == "done") null else "done")
                                    },
                                    shape = RoundedCornerShape(100.dp),
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = MaterialTheme.colorScheme.primary,
                                        selectedLabelColor = Color.White
                                    ),
                                    label = {
                                        Text(
                                            "Завершённые",
                                            fontFamily = NunitoFamily,
                                            fontWeight = FontWeight.Bold,
                                            softWrap = false
                                        )
                                    }
                                )
                            }
                        }
                    }
                }
                if (state.datesNeedCheck) {
                    item(key = "dates_check_banner") {
                        DateCheckBanner(onDismiss = { viewModel.dismissDatesNeedCheck() })
                    }
                }
                items(state.filteredPlantings, key = { it.id }) { planting ->
                    PlantingCard(
                        planting         = planting,
                        pendingAction    = state.pendingTasks[planting.id],
                        snoozedTaskKeys  = state.snoozedTaskKeys,
                        onLogAction      = { viewModel.openActionSheet(planting) },
                        onEditInfo       = { viewModel.openEditSheet(planting) },
                        onDelete         = { viewModel.requestDelete(planting) },
                        onFinishSeason = { viewModel.requestFinishSeason(planting) },
                        onInfo         = { onOpenPlantingInfo(planting.id) },
                        onSetReminder    = { viewModel.requestReminder(planting) },
                        onCancelReminder = { viewModel.cancelBedReminder(planting.id) },
                        onOpenPaywall    = onOpenPaywall
                    )
                }
            }
        }
    }

    // Шторка журнала действий
    state.showActionSheet?.let { planting ->
        // Преселект типа действия (как на «Сегодня»): если у посадки есть просроченный
        // уход или pending-задача — сразу подставляем нужный тип и заметку, чтобы
        // пользователь записал именно то действие, что закрывает задачу.
        val pending = state.pendingTasks[planting.id]
        val overdue = planting.overdueCareTask
        // «Пора собирать урожай» — урожай пишется в harvests (вес, «весь урожай» → done),
        // в списке обычных действий такого пункта нет. Как задача harvest_due на «Сегодня».
        if (overdue == null && pending?.type == "harvest_due") {
            HarvestLogBottomSheet(
                planting  = planting,
                onDismiss = { viewModel.closeActionSheet() },
                onLogged  = { viewModel.onActionLogged(planting.id, "harvest") }
            )
            return@let
        }
        val preselectedType = when {
            overdue != null                    -> careTaskActionType(overdue.name)
            pending?.type == "watering_due"    -> "watering"
            pending?.type == "fertilizing_due" -> "fertilizing"
            pending?.type == "transplant_due"  -> "transplanting"
            pending?.type == "care_task_due"   -> careTaskActionType(pending.careTaskName)
            else                               -> null
        }
        // Заметка: название действия не пишем. Для подкормки — пример удобрения,
        // для «Обработки» — «от чего». Прочее — пусто.
        val preselectedNotes = when {
            // «от чего - препарат», как на «Сегодня» (раньше: только препарат / только «от чего»)
            overdue != null                    -> treatmentNote(overdue.name, overdue.product)
            pending?.type == "fertilizing_due" -> pending.careTaskName
            pending?.type == "care_task_due"   -> treatmentNote(pending.careTaskName)
            else                               -> null
        }
        ActionLogBottomSheet(
            planting = planting,
            preselectedType = preselectedType,
            initialNotes = preselectedNotes,
            onActionLogged = { type -> viewModel.onActionLogged(planting.id, type) },
            onDismiss = { viewModel.closeActionSheet() }
        )
    }

    // Шторка настройки новой посадки
    state.pendingCropId?.let { cropId ->
        PlantingSetupBottomSheet(
            defaultSeedling = state.pendingCropTransplantDays != null,
            beds = state.beds,
            varieties = state.pendingCropVarieties,
            cropFamily = state.pendingCropFamily,
            cropSpacingInRowCm = state.pendingCropSpacingInRowCm,
            cropSpacingBetweenRowsCm = state.pendingCropSpacingBetweenRowsCm,
            onCreateBed = { name, type, widthCm, lengthCm, onSelected -> viewModel.createBed(name, type, widthCm, lengthCm, onSelected) },
            onRenameBed = viewModel::renameBed,
            onDeleteBed = viewModel::deleteBed,
            onConfirm = { date, qty, cond, method, variety, varietyId, bedId -> viewModel.confirmPlanting(cropId, date, qty, cond, method, variety, varietyId, bedId) },
            onDismiss = { viewModel.dismissSetupSheet() }
        )
    }

    // Диалог подтверждения удаления
    state.confirmDeletePlanting?.let { planting ->
        AlertDialog(
            onDismissRequest = { viewModel.dismissDelete() },
            title = {
                Text(
                    "Удалить посадку?",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black
                )
            },
            text = {
                Text(
                    "«${planting.cropName ?: "Посадка"}» будет удалена без возможности восстановления.",
                    fontFamily = NunitoFamily
                )
            },
            confirmButton = {
                TextButton(onClick = { viewModel.confirmDelete(planting.id) }) {
                    Text("Удалить", color = MaterialTheme.colorScheme.error, fontFamily = NunitoFamily, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.dismissDelete() }) {
                    Text("Отмена", fontFamily = NunitoFamily)
                }
            }
        )
    }

    // Диалог подтверждения завершения сезона
    state.confirmFinishSeason?.let { planting ->
        AlertDialog(
            onDismissRequest = { viewModel.dismissFinishSeason() },
            title = {
                Text(
                    "Завершить сезон?",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black
                )
            },
            text = {
                Text(
                    "«${planting.cropName ?: "Посадка"}» будет переведена в архив. Данные сохранятся.",
                    fontFamily = NunitoFamily
                )
            },
            confirmButton = {
                TextButton(onClick = { viewModel.confirmFinishSeason(planting.id) }) {
                    Text("Завершить", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.dismissFinishSeason() }) {
                    Text("Отмена", fontFamily = NunitoFamily)
                }
            }
        )
    }

    // Диалог выбора интервала напоминания об осмотре грядки
    state.reminderPlanting?.let { planting ->
        AlertDialog(
            onDismissRequest = { viewModel.dismissReminder() },
            title = {
                Text(
                    "Напоминать об осмотре",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black
                )
            },
            text = {
                Column {
                    Text(
                        "«${planting.cropName ?: "Посадка"}»: как часто напоминать проверить грядку?",
                        fontFamily = NunitoFamily
                    )
                    Spacer(Modifier.height(12.dp))
                    listOf(1L to "Каждый день", 2L to "Раз в 2 дня", 3L to "Раз в 3 дня").forEach { (days, label) ->
                        TextButton(
                            onClick = { viewModel.setBedReminder(planting.id, planting.cropName, days) },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(label, fontFamily = NunitoFamily, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { viewModel.dismissReminder() }) {
                    Text("Отмена", fontFamily = NunitoFamily)
                }
            }
        )
    }

    // Шторка редактирования существующей посадки
    state.editingPlanting?.let { planting ->
        PlantingEditBottomSheet(
            planting = planting,
            beds = state.beds,
            varieties = state.editingCropVarieties,
            cropFamily = state.editingCropFamily,
            hasSeedling = state.editingCropHasSeedling,
            cropSpacingInRowCm = state.editingCropSpacingInRowCm,
            cropSpacingBetweenRowsCm = state.editingCropSpacingBetweenRowsCm,
            onCreateBed = { name, type, widthCm, lengthCm, onSelected -> viewModel.createBed(name, type, widthCm, lengthCm, onSelected) },
            onRenameBed = viewModel::renameBed,
            onDeleteBed = viewModel::deleteBed,
            onConfirm = { date, qty, cond, method, variety, varietyId, clearVarietyId, bedId -> viewModel.saveEditedInfo(planting.id, date, qty, cond, method, variety, varietyId, clearVarietyId, bedId) },
            onDismiss = { viewModel.dismissEditSheet() }
        )
    }
}

// ─── Баннер «проверьте даты посадки» (после онбординга) ──────────────────────

@Composable
private fun DateCheckBanner(onDismiss: () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.primaryContainer
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Default.Warning, contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(18.dp))
                Text(
                    "Проверьте даты посадки",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 16.sp,
                    color = MaterialTheme.colorScheme.onPrimaryContainer
                )
            }
            Spacer(Modifier.height(4.dp))
            Text(
                "Для культур из онбординга мы поставили сегодняшнюю дату. " +
                    "Откройте посадку (⋮ → «Изменить») и укажите, когда вы посадили — " +
                    "так прогноз и напоминания будут точнее.",
                fontFamily = NunitoFamily,
                fontWeight = FontWeight.SemiBold,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onPrimaryContainer
            )
            Spacer(Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = onDismiss) {
                    Text(
                        "Понятно",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                }
            }
        }
    }
}

// ─── Карточка посадки ────────────────────────────────────────────────────────

private val PENDING_ACTION_LABELS = mapOf(
    "watering_due"    to "Требуется полив",
    "fertilizing_due" to "Требуется подкормка",
    "transplant_due"  to "Требуется пересадка",
    "harvest_due"     to "Пора собирать урожай",
    "care_task_due"   to "Требует ухода",
    "frost_alert"     to "Угроза заморозков"
)

@Composable
private fun PlantingCard(
    planting: Planting,
    pendingAction: TokenStorage.PendingTaskInfo? = null,
    snoozedTaskKeys: Set<String> = emptySet(),
    onLogAction: () -> Unit,
    onEditInfo: () -> Unit,
    onDelete: () -> Unit,
    onFinishSeason: () -> Unit,
    onInfo: () -> Unit,
    onSetReminder: () -> Unit,
    onCancelReminder: () -> Unit,
    onOpenPaywall: () -> Unit = {}
) {
    var menuExpanded by remember { mutableStateOf(false) }

    // Просрочка ухода (care) приходит с сервера и не зависит от обрезанного/сгруппированного
    // кэша «Сегодня» — поэтому показывается на «Посадках» всегда. Ключ снуза совпадает с «Сегодня».
    val overdueCare = planting.overdueCareTask
    val careSnoozed = overdueCare != null && run {
        val key = "care_task_due:${planting.id}:${planting.cropName}:${overdueCare.name}"
        key in snoozedTaskKeys
    }
    val careUrgent = overdueCare != null && !careSnoozed

    // pendingAction (кэш «Сегодня») оставляем только для НЕ-care задач — care идёт с сервера.
    val nonCarePending = pendingAction?.takeIf { it.type != "care_task_due" }
    val nonCareSnoozed = nonCarePending != null && run {
        val key = "${nonCarePending.type}:${planting.id}:${planting.cropName}:${nonCarePending.careTaskName}"
        key in snoozedTaskKeys
    }
    val nonCareUrgent = nonCarePending != null && !nonCareSnoozed

    val isUrgent = careUrgent || nonCareUrgent

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            // Клик по карточке открывает информацию о посадке. Вложенные кнопки
            // (меню ⋮, «Записать действие») перехватывают свои клики сами.
            .clickable(onClick = onInfo),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
            disabledContainerColor = MaterialTheme.colorScheme.surface
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            // ── Верхний ряд: имя + бейдж стадии + меню ──
            Row(
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    // Имя культуры
                    Text(
                        planting.cropName ?: "Культура #${planting.cropId}",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 17.sp,
                        color = MaterialTheme.colorScheme.onBackground,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    // Компактная мета: дата посева · кол-во
                    val metaParts = buildList {
                        planting.sownAt?.let { add(formatIsoDate(it)) }
                        planting.quantity?.let { if (it > 1) add("$it раст.") }
                        planting.variety?.takeIf { it.isNotBlank() }?.let { add("сорт «$it»") }
                    }
                    if (metaParts.isNotEmpty()) {
                        Text(
                            metaParts.joinToString(" · "),
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    // Последнее действие
                    planting.lastActionAt?.let {
                        Text(
                            "Последнее действие: ${formatIsoDate(it)}",
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    // Требует ухода — просроченная/наступившая care-задача (источник: сервер)
                    if (overdueCare != null) {
                        val base = buildString {
                            append("Требуется: ${overdueCare.name}")
                            if (overdueCare.daysOverdue > 0) append(" · просрочено ${overdueCare.daysOverdue} дн.")
                        }
                        Text(
                            text = if (careSnoozed) "$base (отложено)" else base,
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = if (careSnoozed)
                                MaterialTheme.colorScheme.onSurfaceVariant
                            else
                                MaterialTheme.colorScheme.error
                        )
                        // Подсказка «чем обрабатывать» — рекомендованный препарат
                        overdueCare.product?.let { prod ->
                            Text(
                                text = "Препарат: $prod",
                                fontFamily = NunitoFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    // Прочие pending-задачи (полив/подкормка/пересадка/урожай/заморозки) — кэш «Сегодня»
                    if (nonCarePending != null) {
                        val baseLabel = when (nonCarePending.type) {
                            "fertilizing_due" ->
                                // careTaskName для fertilizing_due бэкенд не передаёт — fallback на ярлык
                                nonCarePending.careTaskName?.let { "Требуется подкормка: $it" }
                                    ?: PENDING_ACTION_LABELS[nonCarePending.type]
                                    ?: nonCarePending.type
                            else ->
                                PENDING_ACTION_LABELS[nonCarePending.type] ?: nonCarePending.type
                        }
                        Text(
                            text = if (nonCareSnoozed) "$baseLabel (отложено)" else baseLabel,
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = if (nonCareSnoozed)
                                MaterialTheme.colorScheme.onSurfaceVariant
                            else
                                MaterialTheme.colorScheme.error
                        )
                    }
                    // Следующая задача
                    planting.nextCareTask?.let { next ->
                        val whenText = when {
                            next.daysUntil <= 0 -> "сегодня"
                            next.daysUntil == 1 -> "завтра"
                            else                -> "через ${next.daysUntil} дн."
                        }
                        Text(
                            text = "→ ${next.name}: $whenText",
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.tertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                // Правая колонка: бейдж стадии + меню
                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    // Pill-бейдж «только чтение» — посадка сверх free-набора без подписки.
                    if (planting.locked) {
                        Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceVariant) {
                            Text(
                                text = "Только чтение",
                                fontFamily = NunitoFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                softWrap = false
                            )
                        }
                    }
                    // Pill-бейдж стадии
                    Surface(
                        shape = CircleShape,
                        color = if (isUrgent)
                            MaterialTheme.colorScheme.errorContainer
                        else
                            MaterialTheme.colorScheme.primaryContainer
                    ) {
                        Text(
                            text = if (isUrgent) "Уход!" else (STAGE_LABELS[planting.stage] ?: planting.stage),
                            fontFamily = NunitoFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp,
                            color = if (isUrgent)
                                MaterialTheme.colorScheme.error
                            else
                                MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            softWrap = false
                        )
                    }
                    Box {
                        IconButton(
                            onClick = { menuExpanded = true },
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Default.MoreVert, contentDescription = "Меню", modifier = Modifier.size(18.dp))
                        }
                        DropdownMenu(
                            expanded = menuExpanded,
                            onDismissRequest = { menuExpanded = false }
                        ) {
                            DropdownMenuItem(
                                text = { Text("Информация о посадке", fontFamily = NunitoFamily) },
                                onClick = { menuExpanded = false; onInfo() }
                            )
                            // Правка закрыта на заблокированной посадке; завершение сезона и
                            // удаление остаются — их разрешает и бэкенд (isPlantingLocked).
                            if (!planting.locked) {
                                DropdownMenuItem(
                                    text = { Text("Редактировать информацию", fontFamily = NunitoFamily) },
                                    onClick = { menuExpanded = false; onEditInfo() }
                                )
                            }
                            DropdownMenuItem(
                                text = { Text("Напоминание об осмотре", fontFamily = NunitoFamily) },
                                onClick = { menuExpanded = false; onSetReminder() }
                            )
                            DropdownMenuItem(
                                text = { Text("Отключить напоминание", fontFamily = NunitoFamily) },
                                onClick = { menuExpanded = false; onCancelReminder() }
                            )
                            DropdownMenuItem(
                                text = { Text("Завершить сезон", fontFamily = NunitoFamily) },
                                onClick = { menuExpanded = false; onFinishSeason() }
                            )
                            DropdownMenuItem(
                                text = { Text("Удалить посадку", fontFamily = NunitoFamily, color = MaterialTheme.colorScheme.error) },
                                onClick = { menuExpanded = false; onDelete() }
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            // Заблокированная посадка: записывать действия нельзя (бэкенд вернёт 402),
            // вместо кнопки — путь к оплате.
            if (planting.locked) {
                Text(
                    text = "Бесплатно ведутся 3 посадки. Эта — только для чтения.",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    onClick = onOpenPaywall,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text(
                        text = "Оформить «Дачник Про»",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.Black,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            } else {
                Button(
                    onClick = onLogAction,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Edit,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "Записать действие",
                        fontFamily = NunitoFamily,
                        fontWeight = FontWeight.Black,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

// ─── Шторка: настройка новой посадки ────────────────────────────────────────

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlantingSetupBottomSheet(
    defaultSeedling: Boolean,
    beds: List<GardenBed>,
    varieties: List<CropVariety> = emptyList(),
    cropFamily: String?,
    cropSpacingInRowCm: Int? = null,
    cropSpacingBetweenRowsCm: Int? = null,
    onCreateBed: (name: String, type: String, widthCm: Int?, lengthCm: Int?, onSelected: (GardenBed) -> Unit) -> Unit,
    onRenameBed: (bed: GardenBed, name: String, widthCm: Int?, lengthCm: Int?) -> Unit,
    onDeleteBed: (bed: GardenBed) -> Unit,
    onConfirm: (date: String, quantity: Int, conditions: String, sowingMethod: String, variety: String?, varietyId: Int?, bedId: Int?) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var date by remember { mutableStateOf(LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE)) }
    var quantity by remember { mutableStateOf("1") }
    var variety by remember { mutableStateOf("") }
    var conditions by remember { mutableStateOf("soil") }
    var sowingMethod by remember(defaultSeedling) { mutableStateOf(if (defaultSeedling) "seedling" else "direct") }
    var bedId by remember { mutableStateOf<Int?>(null) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        // Шторка — отдельное окно со своим фокусом: LocalFocusManager берём ВНУТРИ неё,
        // снаружи clearFocus() до полей шторки не дотягивается.
        val focusManager = LocalFocusManager.current
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight()   // шторка формы всегда во весь экран — не прыгает от клавиатуры
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 32.dp)
                .navigationBarsPadding()
                .imePadding(),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                "Параметры посадки",
                fontFamily = NunitoFamily,
                fontWeight = FontWeight.Black,
                fontSize = 20.sp,
                color = MaterialTheme.colorScheme.onBackground
            )

            DateField(label = "Дата посадки", isoDate = date, onDateChange = { date = it })

            OutlinedTextField(
                value = quantity,
                onValueChange = { if (it.all(Char::isDigit)) quantity = it },
                label = { Text("Количество растений", fontFamily = NunitoFamily) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                shape = RoundedCornerShape(12.dp)
            )

            VarietyField(
                value = variety,
                onValueChange = { variety = it },
                varieties = varieties,
            )

            BedPickerField(
                beds = beds,
                selectedBedId = bedId,
                cropFamily = cropFamily,
                cropSpacingInRowCm = cropSpacingInRowCm,
                cropSpacingBetweenRowsCm = cropSpacingBetweenRowsCm,
                allowClear = true,
                onSelect = { bed ->
                    bedId = bed?.id
                    if (bed != null) conditions = bed.type
                },
                onCreate = { name, type, widthCm, lengthCm ->
                    onCreateBed(name, type, widthCm, lengthCm) { created -> bedId = created.id; conditions = created.type }
                },
                onRename = onRenameBed,
                onDelete = { bed -> if (bedId == bed.id) bedId = null; onDeleteBed(bed) },
            )
            // «Условия» (грунт/теплица) убраны из формы создания: значение берётся из типа
            // выбранной грядки (иначе дефолт «грунт»), поменять можно в карточке посадки.

            // Выбор способа только у культур с рассадой (transplant_days): морковь, картофель, кусты и т.п.
            // сажают одним способом — sowingMethod остаётся "direct".
            if (defaultSeedling) {
                Text(
                    "Способ посадки",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 14.sp,
                    color = MaterialTheme.colorScheme.onBackground
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = sowingMethod == "direct",
                        onClick = { focusManager.clearFocus(); sowingMethod = "direct" },
                        shape = RoundedCornerShape(100.dp),
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary,
                            selectedLabelColor = Color.White
                        ),
                        label = { Text("Сразу в грунт", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                    )
                    FilterChip(
                        selected = sowingMethod == "seedling",
                        onClick = { focusManager.clearFocus(); sowingMethod = "seedling" },
                        shape = RoundedCornerShape(100.dp),
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary,
                            selectedLabelColor = Color.White
                        ),
                        label = { Text("Через рассаду", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            Button(
                onClick = {
                    val matched = varieties.find { it.name.equals(variety.trim(), ignoreCase = true) }
                    onConfirm(date, quantity.toIntOrNull() ?: 1, conditions, sowingMethod, if (matched != null) null else variety.trim().ifEmpty { null }, matched?.id, bedId)
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Icon(
                    imageVector = Icons.Default.Spa,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "Посадить",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    softWrap = false
                )
            }
        }
    }
}

// Поле «Сорт»: свободный ввод + подсказки из справочника (крупный список — выпадающее меню,
// как CropsScreen; при выборе сорта из списка бэкенд сам подставит его имя в variety).
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun VarietyField(
    value: String,
    onValueChange: (String) -> Unit,
    varieties: List<CropVariety>,
) {
    var expanded by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    val filtered = remember(value, varieties) {
        if (value.isBlank()) varieties else varieties.filter { it.name.contains(value, ignoreCase = true) }
    }
    ExposedDropdownMenuBox(expanded = expanded && filtered.isNotEmpty(), onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = value,
            onValueChange = { onValueChange(it.take(120)); expanded = true },
            label = { Text("Сорт (необязательно)", fontFamily = NunitoFamily) },
            placeholder = {
                Text(
                    varieties.firstOrNull()?.name?.let { "Например: $it" } ?: "Введите сорт",
                    fontFamily = NunitoFamily
                )
            },
            modifier = Modifier.fillMaxWidth().menuAnchor(),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            trailingIcon = if (varieties.isNotEmpty()) {
                { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) }
            } else null,
        )
        if (varieties.isNotEmpty()) {
            ExposedDropdownMenu(expanded = expanded && filtered.isNotEmpty(), onDismissRequest = { expanded = false }) {
                filtered.forEach { v ->
                    DropdownMenuItem(
                        text = { Text(v.name + (if (v.isHybrid) " F1" else ""), fontFamily = NunitoFamily) },
                        onClick = { onValueChange(v.name); expanded = false; focusManager.clearFocus() }
                    )
                }
            }
        }
    }
}

// ─── Шторка: редактирование существующей посадки ─────────────────────────────

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlantingEditBottomSheet(
    planting: Planting,
    beds: List<GardenBed>,
    varieties: List<CropVariety> = emptyList(),
    cropFamily: String?,
    hasSeedling: Boolean? = null,
    cropSpacingInRowCm: Int? = null,
    cropSpacingBetweenRowsCm: Int? = null,
    onCreateBed: (name: String, type: String, widthCm: Int?, lengthCm: Int?, onSelected: (GardenBed) -> Unit) -> Unit,
    onRenameBed: (bed: GardenBed, name: String, widthCm: Int?, lengthCm: Int?) -> Unit,
    onDeleteBed: (bed: GardenBed) -> Unit,
    onConfirm: (date: String, quantity: Int, conditions: String, sowingMethod: String, variety: String?, varietyId: Int?, clearVarietyId: Boolean, bedId: Int?) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    val initialDate = planting.sownAt?.take(10) ?: LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE)

    var date by remember { mutableStateOf(initialDate) }
    var quantity by remember { mutableStateOf((planting.quantity ?: 1).toString()) }
    var variety by remember { mutableStateOf(planting.variety ?: "") }
    var conditions by remember { mutableStateOf(planting.conditions ?: "soil") }
    var sowingMethod by remember { mutableStateOf(if (planting.sowingMethod == "direct") "direct" else "seedling") }
    var bedId by remember { mutableStateOf(planting.bedId) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        // Шторка — отдельное окно со своим фокусом: LocalFocusManager берём ВНУТРИ неё,
        // снаружи clearFocus() до полей шторки не дотягивается.
        val focusManager = LocalFocusManager.current
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight()   // шторка формы всегда во весь экран — не прыгает от клавиатуры
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 32.dp)
                .navigationBarsPadding()
                .imePadding(),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                "Редактировать: ${planting.cropName ?: "посадку"}",
                fontFamily = NunitoFamily,
                fontWeight = FontWeight.Black,
                fontSize = 20.sp,
                color = MaterialTheme.colorScheme.onBackground
            )

            DateField(label = "Дата посадки", isoDate = date, onDateChange = { date = it })

            OutlinedTextField(
                value = quantity,
                onValueChange = { if (it.all(Char::isDigit)) quantity = it },
                label = { Text("Количество растений", fontFamily = NunitoFamily) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                shape = RoundedCornerShape(12.dp)
            )

            VarietyField(
                value = variety,
                onValueChange = { variety = it },
                varieties = varieties,
            )

            BedPickerField(
                beds = beds,
                selectedBedId = bedId,
                cropFamily = cropFamily,
                cropSpacingInRowCm = cropSpacingInRowCm,
                cropSpacingBetweenRowsCm = cropSpacingBetweenRowsCm,
                allowClear = false,
                excludePlantingId = planting.id,
                onSelect = { bed ->
                    bedId = bed?.id
                    if (bed != null) conditions = bed.type
                },
                onCreate = { name, type, widthCm, lengthCm ->
                    onCreateBed(name, type, widthCm, lengthCm) { created -> bedId = created.id; conditions = created.type }
                },
                onRename = onRenameBed,
                onDelete = { bed -> if (bedId == bed.id) bedId = null; onDeleteBed(bed) },
            )

            Text(
                "Место посадки",
                fontFamily = NunitoFamily,
                fontWeight = FontWeight.Black,
                fontSize = 14.sp,
                color = MaterialTheme.colorScheme.onBackground
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = conditions == "soil",
                    onClick = { conditions = "soil" },
                    shape = RoundedCornerShape(100.dp),
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = MaterialTheme.colorScheme.primary,
                        selectedLabelColor = Color.White
                    ),
                    label = { Text("Грунт", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                )
                FilterChip(
                    selected = conditions == "greenhouse",
                    onClick = { conditions = "greenhouse" },
                    shape = RoundedCornerShape(100.dp),
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = MaterialTheme.colorScheme.primary,
                        selectedLabelColor = Color.White
                    ),
                    label = { Text("Теплица", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                )
            }

            // Выбор способа только у культур с рассадой; старую посадку «через рассаду» оставляем редактируемой.
            if (hasSeedling == true || planting.sowingMethod == "seedling") {
                Text(
                    "Способ посадки",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 14.sp,
                    color = MaterialTheme.colorScheme.onBackground
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = sowingMethod == "direct",
                        onClick = { focusManager.clearFocus(); sowingMethod = "direct" },
                        shape = RoundedCornerShape(100.dp),
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary,
                            selectedLabelColor = Color.White
                        ),
                        label = { Text("Сразу в грунт", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                    )
                    FilterChip(
                        selected = sowingMethod == "seedling",
                        onClick = { focusManager.clearFocus(); sowingMethod = "seedling" },
                        shape = RoundedCornerShape(100.dp),
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary,
                            selectedLabelColor = Color.White
                        ),
                        label = { Text("Через рассаду", fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            Button(
                onClick = {
                    val matched = varieties.find { it.name.equals(variety.trim(), ignoreCase = true) }
                    // Свободный текст, не совпавший ни с одним сортом справочника, явно снимает
                    // старую привязку variety_id (clear_variety_id) — иначе расчёт срока молча
                    // остался бы от прежнего выбранного сорта, хотя имя на экране уже другое.
                    val clearVarietyId = matched == null && planting.varietyId != null
                    // Культура без рассады и выбор скрыт — не сохраняем «рассаду» из старого дефолта (null → seedling).
                    val method = if (hasSeedling == false && planting.sowingMethod != "seedling") "direct" else sowingMethod
                    onConfirm(date, quantity.toIntOrNull() ?: 1, conditions, method, if (matched != null) null else variety.trim().ifEmpty { null }, matched?.id, clearVarietyId, bedId)
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Text(
                    "Сохранить",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    softWrap = false
                )
            }
        }
    }
}


